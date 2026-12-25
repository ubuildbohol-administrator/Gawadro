import zipfile,fitz,json,io,glob,os
from PIL import Image
ids=['contour','night','waves','common','court','leaves','banig','headline','circuit','guilloche','pencils']; names=json.load(open('tex/names.json',encoding='utf8'))
W,H,C,R=512,362,16,13; A=Image.new('RGB',(W*C,H*R),'#0E141B'); z={i:zipfile.ZipFile(f'raw/{i}.zip') for i in ids}; miss=0
for i,n in enumerate(names):
    q=z[ids[i%11]]; f=[x for x in q.namelist() if n in x]
    if not f: miss+=1; f=[q.namelist()[i]]
    p=fitz.open(stream=q.read(f[0]),filetype='pdf')[0]; k=W/p.rect.width*2; m=p.get_pixmap(matrix=fitz.Matrix(k,k)); im=Image.frombytes('RGB',(m.width,m.height),m.samples).resize((W,H),Image.LANCZOS); A.paste(im,(i%C*W,i//C*H))
A.save('tex/atlas.jpg',quality=93); print('missing',miss,A.size,os.path.getsize('tex/atlas.jpg')); A.resize((2048,1176)).save('raw/atlas_s.jpg')
