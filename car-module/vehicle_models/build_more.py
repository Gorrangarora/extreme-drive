import os
from vkit import *
from models_more import *
from PIL import Image, ImageDraw
OUT = os.environ.get("OUT","models"); os.makedirs(OUT, exist_ok=True)
V=[]
def add(prefix, fn, variants):
    for n,c in variants: V.append((f"{prefix}_{n}", (lambda fn=fn,c=c,n=n,prefix=prefix: fn(f"{prefix}_{n}",c))))
add("jeep_open_willys", build_jeep, [("olive",(86,96,56)),("sand",(196,170,115)),("red",(170,32,30))])
add("sports_supercar_wedge", build_supercar, [("yellow",(245,195,15)),("red",(200,20,25)),("orange",(235,110,20))])
add("sports_gt_fastback", lambda n,c: build_gt(n,c[0],c[1]), [("blue",((30,70,150),(240,240,240))),("red",((185,25,30),(25,25,28))),("black",((26,26,30),(210,170,40)))])
add("sports_coupe_modern", build_coupe, [("silver",(168,172,180)),("red",(190,25,35)),("teal",(40,130,140))])
add("convertible_roadster", build_convertible, [("red",(190,28,32)),("cream",(228,220,190)),("green",(24,84,60))])
add("atv_quad", build_atv, [("red",(190,28,30)),("green",(60,100,50)),("yellow",(240,190,20))])
add("buggy_beach", build_beach_buggy, [("orange",(240,120,20)),("turquoise",(30,160,170)),("yellow",(245,205,30))])
add("buggy_dune_sandrail", build_dune_buggy, [("red",(195,30,30)),("yellow",(240,195,20)),("blue",(30,80,170))])
tiles=[];rear=[]
for fn,f in V:
    m=f(); sc=m.scene(); export(sc,f"{OUT}/{fn}.glb")
    tiles.append((fn,render(sc,az=38,el=13,W=560,H=370,fov_scale=1.55)))
    rear.append((fn,render(sc,az=-142,el=13,W=560,H=370,fov_scale=1.55)))
    print("ok",fn,sum(len(g.faces) for g in sc.geometry.values()),flush=True)
def sheet(t,path,cols=4):
    rows=(len(t)+cols-1)//cols; S=Image.new("RGB",(cols*560,rows*370),(40,42,46))
    for i,(n,im) in enumerate(t):
        S.paste(im,((i%cols)*560,(i//cols)*370)); ImageDraw.Draw(S).text(((i%cols)*560+10,(i//cols)*370+8),n,fill=(255,255,255))
    S.save(path)
sheet(tiles,f"{OUT}/_preview2_front.png"); sheet(rear,f"{OUT}/_preview2_rear.png")
