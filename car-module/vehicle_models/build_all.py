import os, sys
from vkit import *
from models_cars import *
from models_bikes import *
from PIL import Image, ImageDraw
OUT = os.environ.get("OUT","models"); os.makedirs(OUT, exist_ok=True)
V = []  # (file, builder)
for n,c in (("green",(18,78,58)),("white",(232,232,235)),("red",(190,25,30)),("blue",(35,70,150))):
    V.append((f"car_sierra_sedan_{n}", lambda c=c,n=n: build_sierra(f"sierra_{n}",c)))
V += [("suv_bronco_grey",  lambda: build_bronco("bronco_grey",(170,176,172))),
      ("suv_bronco_blue_offroad", lambda: build_bronco("bronco_blue",(62,112,132),big=True,gold=True,tan=True)),
      ("suv_bronco_black", lambda: build_bronco("bronco_black",(30,30,34)))]
for n,c in (("red",(160,20,20)),("green",(40,170,45)),("olive",(96,102,42))):
    V.append((f"bike_hornet_naked_{n}", lambda c=c,n=n: build_hornet(f"hornet_{n}",c)))
for n,c in (("black",(22,22,24)),("maroon",(105,18,30)),("armygreen",(62,82,58)),("blue",(30,55,115))):
    V.append((f"bike_bullet_classic_{n}", lambda c=c,n=n: build_bullet(f"bullet_{n}",c)))
tiles=[]; rear=[]
for fn,f in V:
    m=f(); sc=m.scene(); export(sc,f"{OUT}/{fn}.glb")
    tiles.append((fn, render(sc,az=38,el=13,W=560,H=370,fov_scale=1.55)))
    rear.append((fn, render(sc,az=-142,el=13,W=560,H=370,fov_scale=1.55)))
    print("ok",fn,flush=True)
for key,a in build_ammo().items():
    export(a.scene(),f"{OUT}/{key}.glb"); print("ok",key)
def sheet(t,path,cols=4):
    rows=(len(t)+cols-1)//cols; S=Image.new("RGB",(cols*560,rows*370),(40,42,46))
    for i,(n,im) in enumerate(t):
        S.paste(im,((i%cols)*560,(i//cols)*370)); ImageDraw.Draw(S).text(((i%cols)*560+10,(i//cols)*370+8),n,fill=(255,255,255))
    S.save(path)
sheet(tiles,f"{OUT}/_preview_front.png"); sheet(rear,f"{OUT}/_preview_rear.png")
