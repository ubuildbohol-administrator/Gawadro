import sys,glob; from PIL import Image,ImageDraw
f=sorted(glob.glob('out/s*.png'),key=lambda n:float(n.replace('\\','/').split('/s')[-1][:-4])); lo,hi=float(sys.argv[1]),float(sys.argv[2]); f=[x for x in f if lo<=float(x.replace('\\','/').split('/s')[-1][:-4])<hi]; c=int(sys.argv[3]); w=1920//c; h=w*9//16
s=Image.new('RGB',(w*c,h*((len(f)+c-1)//c)))
for i,x in enumerate(f): im=Image.open(x).convert('RGB').resize((w,h)); ImageDraw.Draw(im).text((6,4),x[5:-4],fill='#ff0'); s.paste(im,(i%c*w,i//c*h))
s.save('raw/st.png')
