"""Build the game copies from the measurement/assets directory of the approved r2 ZIP.
Usage: python scripts/prepare-models.py SOURCE_DIR GLTFPACK (1.3.0)
Requires Python, NumPy and Pillow. Original files are opened read-only.
"""
import io
import json
import math
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

source, packer = Path(sys.argv[1]), Path(sys.argv[2]).resolve()
dest = Path(__file__).resolve().parents[1] / 'public/models'
dest.mkdir(parents=True, exist_ok=True)

def padded(data, pad=b'\x00'):
    return data + pad * (-len(data) % 4)

def export(name, folder):
    raw = (source / (name + '.glb')).read_bytes()
    size = struct.unpack_from('<I', raw, 12)[0]
    model = json.loads(raw[20:20+size])
    data = bytearray(raw[28+size:])
    nodes = model['nodes']
    if name == 'player':
        root = next(n for n in nodes if n['name'] == 'PLAYER_ROOT')
        root['children'] = [i for i in root['children'] if nodes[i]['name'] not in ('ARM_L','ARM_R','HEAD_LOW','EYE')]
        angle = math.radians(-36)
        # Rotate the head about the neck joint, leaving the torso in the original pose.
        cy, cz = .21, .008
        for i in root['children']:
            node = nodes[i]
            if 'Upper torso' == node['name']:
                continue
            node['rotation'] = [math.sin(angle/2),0,0,math.cos(angle/2)]
            node['translation'] = [0, cy-cy*math.cos(angle)+cz*math.sin(angle), cz-cy*math.sin(angle)-cz*math.cos(angle)]
            if 'Hair' in node['name']:
                # Sweep the fringe backwards. The forehead remains the original skin surface.
                for prim in model['meshes'][node['mesh']]['primitives']:
                    acc = model['accessors'][prim['attributes']['POSITION']]
                    view = model['bufferViews'][acc['bufferView']]
                    pos = np.frombuffer(data, '<f4', acc['count']*3, view.get('byteOffset',0)+acc.get('byteOffset',0)).reshape(-1,3)
                    weight = np.clip((-pos[:,2]-.006)/.065,0,1)
                    pos[:,2] += .029*weight*weight*(3-2*weight)
                    acc['min'],acc['max'] = pos.min(0).tolist(),pos.max(0).tolist()
        keep = [i for i in range(len(nodes)) if i in root['children'] or nodes[i] is root]
        root['children'] = [keep.index(i) for i in root['children']]
        model['nodes'] = [nodes[i] for i in keep]
        model['scenes'][0]['nodes'] = [model['nodes'].index(root)]
    if name == 'arms':
        # Keep the shoulders fixed and bend the distal sleeve and cuff toward the white line.
        # The matching hand mount uses the same rigid transform at the wrist.
        def floats(index):
            acc=model['accessors'][index]
            view=model['bufferViews'][acc['bufferView']]
            return np.frombuffer(data,'<f4',acc['count']*3,view.get('byteOffset',0)+acc.get('byteOffset',0)).reshape(-1,3).copy()
        def attribute(values):
            nonlocal data
            data=bytearray(padded(data))
            model['bufferViews'].append({'buffer':0,'byteOffset':len(data),'byteLength':values.nbytes})
            data.extend(values.tobytes())
            model['accessors'].append({'bufferView':len(model['bufferViews'])-1,'componentType':5126,'type':'VEC3','count':len(values),'min':values.min(0).tolist(),'max':values.max(0).tolist()})
            return len(model['accessors'])-1
        for node in nodes:
            if 'mesh' not in node: continue
            side=node['name'][-1]
            sign=1 if side=='R' else -1
            mesh=model['meshes'][node['mesh']]
            mesh['extras']['targetNames'][-1]='FallReach'
            for prim in mesh['primitives']:
                pos=floats(prim['attributes']['POSITION'])
                normal=floats(prim['attributes']['NORMAL'])
                weight=np.clip((.28-pos[:,1])/.13,0,1)
                weight=weight*weight*(3-2*weight)
                a=sign*np.radians(86)*weight
                wrist=np.array([sign*.197,.105,-.038])
                local=pos-wrist
                out=local.copy()
                out[:,0]=local[:,0]*np.cos(a)+local[:,2]*np.sin(a)
                out[:,2]=-local[:,0]*np.sin(a)+local[:,2]*np.cos(a)
                out+=wrist+weight[:,None]*np.array([-sign*.012,-.036,.14])
                normals=normal.copy()
                normals[:,0]=normal[:,0]*np.cos(a)+normal[:,2]*np.sin(a)
                normals[:,2]=-normal[:,0]*np.sin(a)+normal[:,2]*np.cos(a)
                prim['targets'][-1]={'POSITION':attribute((out-pos).astype('<f4')),'NORMAL':attribute((normals-normal).astype('<f4'))}
    if name == 'street':
        for node in nodes:
            if node.get('name') not in ('Road / finish macro', 'ROAD_ZERO','MARK_TARGET'):
                node.pop('name',None)
    if name.startswith('hand_'):
        model['animations'] = [clip for clip in model['animations'] if clip['name'] in ('G','Fist_Full')]
    for img in model.get('images', []):
        view = model['bufferViews'][img['bufferView']]
        start = view.get('byteOffset',0)
        im = Image.open(io.BytesIO(data[start:start+view['byteLength']]))
        if 'A' in im.getbands() and im.getchannel('A').getextrema()[0] < 255:
            continue
        if name == 'street':
            limit = 1280 if img.get('name')=='v05-close-base-candidate' else 768
            im.thumbnail((limit,limit),Image.Resampling.LANCZOS)
        pic=io.BytesIO()
        im.convert('RGB').save(pic,format='JPEG',quality=85 if name=='street' else 91,subsampling=0)
        if len(pic.getvalue()) < view['byteLength']:
            data = bytearray(padded(data))
            view['byteOffset'],view['byteLength'] = len(data),len(pic.getvalue())
            data.extend(pic.getvalue())
            img['mimeType']='image/jpeg'
    data=padded(data)
    model['buffers'][0]['byteLength']=len(data)
    doc=padded(json.dumps(model,separators=(',',':')).encode(),b' ')
    intermediate=folder/(name+'.glb')
    intermediate.write_bytes(struct.pack('<4sIIII',b'glTF',2,28+len(data)+len(doc),len(doc),0x4e4f534a)+doc+struct.pack('<II',len(data),0x004e4942)+data)
    options=['-kn','-noq'] if name=='street' else ['-kn']
    # Keep both triangles of every road tile; reducing a two-triangle tile opens a visible hole.
    if name.startswith('hand_'):
        options += ['-si','0.38','-se','0.001']
    subprocess.run([packer,'-i',intermediate,'-o',dest/(name+'.glb'),'-cc','-ce','ext','-vp','16',*options],check=True)

with tempfile.TemporaryDirectory() as tmp:
    for name in ('street','player','arms','hand_L','hand_R'):
        export(name,Path(tmp))

settings=json.loads((source/'scene-settings.json').read_text())
mount=json.loads((source/'cuff-mounts.json').read_text())
contract={'roofHeight':settings['roof_head_gap_m'],'lens':settings['cameras']['CAM_TOP']['lens_mm'],
          'sun':settings['lighting']['v05_sun_to_light_blender'],'mounts':{}}
for side, cfg in mount.items():
    contract['mounts'][side]={key:cfg[key] for key in ['position','quat','wristScale']}
    contract['mounts'][side]['color']=cfg['skin_color_fit']['blend_multiply_linear']
(dest.parents[1]/'src'/'course.json').write_text(json.dumps(contract,indent=2)+'\n')
