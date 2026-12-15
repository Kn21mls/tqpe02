"""Student v3. All dimensions in millimetres. +Y faces forward, -X is the pupil's left."""
from math import sin, cos, pi, exp, copysign

# One vertex colour stream carries cloth shading, tailoring and the small insignia.
# Keep rigid face surfaces separate so first person never has to slice a mesh.
paint = bm.verts.layers.float_color.new("Col")


def rgb(hexcode):
    if isinstance(hexcode, str):
        return tuple((v/255)**2.2 for v in bytes.fromhex(hexcode))
    return (hexcode,)*3 if isinstance(hexcode, (float, int)) else hexcode


def vertex(point, colour):
    v = bm.verts.new(Vector(point)*.001)
    v[tag_layer] = CURRENT[0]
    v[paint] = (*rgb(colour), 1)
    return v


def face(indices, mat, smooth=True):
    f = bm.faces.new(indices)
    f.material_index = SLOT[mat]
    f.smooth = smooth


def bridge(a, b, mat, closed=True):
    for i in range(0 if closed else 1, len(a)):
        face([a[i-1], a[i], b[i], b[i-1]], mat)


def loft(mat, rows, n=12, x=0, y=0, tone=1, power=1, adjust=None, caps=True):
    # Rows are height, half width, half depth, optional centre offsets and tone.
    old = None
    for row in rows:
        h, rx, ry, dx, dy, c = (*row, 0, 0, tone)[:6]
        if len(row) < 6:
            c = tone
        ring = []
        for j in range(n):
            a = 2*pi*j/n
            u, v = sin(a), cos(a)
            p = [x+dx+rx*copysign(abs(u)**power,u), y+dy+ry*copysign(abs(v)**power,v), h]
            if adjust:
                p, c1 = adjust(p, c, a)
            else:
                c1 = c
            ring.append(vertex(p, c1))
        if old is not None:
            bridge(ring, old, mat)
        elif caps:
            face(ring, mat)
        old = ring
    if caps:
        face(old[::-1], mat)


def oval(mat, x, y, h, w, d, r, c=1, n=8, k=5):
    loft(mat, [(h+r*sin(t), w*cos(t), d*cos(t)) for t in
               [2.94*(i/(k-1)-.5) for i in range(k)]], n, x, y, c)


def panel(mat, pts, depth, c):
    # A single cloth panel, facing +Y. Normal order matters for the armature.
    poly = [vertex((x, depth(x,z) if callable(depth) else depth, z), c) for x,z in pts]
    if sum(a.co.x*b.co.z-a.co.z*b.co.x for a,b in zip(poly,poly[1:]+poly[:1])) > 0:
        poly.reverse()
    face(poly, mat, False)


def bar(mat, a, b, width, depth, c):
    x,z = a
    dx,dz = b[0]-x,b[1]-z
    t = width*.5 / math.hypot(dx,dz)
    u,v = dz*t,-dx*t
    panel(mat, [(x-u,z-v),(x+u,z+v),(b[0]+u,b[1]+v),(b[0]-u,b[1]-v)], depth,c)


part("pelvis")
loft("trousers", [(827,90,60),(858,159,95),(917,176,105),(992,157,88)], 18, power=.84)
part("torso")
coat = [(892,180,111),(902,185,114),(994,181,112),(1080,169,103),
        (1150,168,101),(1220,177,109),(1290,190,115),(1360,201,117),
        (1410,209,112),(1445,214,99),(1463,199,88),(1480,135,77),(1495,65,61)]
def tailor(p,c,a):
    x,y,z=p
    crease=sin(8*a+.003*z)*sin(3*a-.006*z)
    p[1] += cos(a)*crease*2.5
    if z<920 and y>0:
        p[2] += 50*exp(-(x/46)**2)
    if z>=1445:
        p[2]-=max(0,abs(x)-83)*.135
    return p, (.79+crease*.1)*(.82 if z<905 else 1)*(.78 if abs(x)<1 and y<0 else 1)
loft("jacket",coat,28,power=.82,adjust=tailor)

def front(x,z):
    for a,b in zip(coat,coat[1:]):
        if z<=b[0]:
            t=max(0,(z-a[0])/(b[0]-a[0]))
            w=a[1]+(b[1]-a[1])*t
            d=a[2]+(b[2]-a[2])*t
            return d*max(0,1-(abs(x)/w)**2.44)**.41
    return 60


def field(offset):
    return lambda x,z: front(x,z)+offset

# Vertical front closure, flap pockets and centre vent.
for z0,z1 in zip(coat[2:6],coat[3:7]):
    bar('jacket',(6,z0[0]),(6,z1[0]),3,field(3),.34)
for z in (1030,1140):
    oval("badge", 4,front(4,z)+5,z,9,4,9,"171b23",8,3)
    oval("badge", 4,front(4,z)+8,z,5.6,1.5,5.6,"40434a",6,3)
for s in (-1,1):
    for x in range(61,145,21):
        z=1082-(x-61)*.11
        panel('jacket',[(s*x,z),(s*(x+21),z-2.31),(s*(x+21),z-26.31),(s*x,z-24)],field(5),.98)
        bar("jacket",(s*x,z),(s*(x+21),z-2.31),3,field(6),.23)
    for z0,z1 in zip(coat[2:7],coat[3:8]):
        bar('jacket',(s*62,z0[0]),(s*62,z1[0]),1.6,field(3),.60)

# Follow the chest curvature so the collar, lapels and silk remain together as the spine bends.
def bib(mat,rows,offset,c):
    for (z,w),(zz,ww) in zip(rows,rows[1:]):
        for s in [-1,1]:
            panel(mat,[(0,z),(s*w,z),(s*ww,zz),(0,zz)],field(offset),c)

bib("shirt",[(1501,52),(1485,66),(1463,74),(1445,73),(1410,66),(1360,54),(1290,41),(1220,22),(1140,4)],5,"edf1f2")
loft("shirt",[(1466,74,76),(1497,65,65),(1513,58,57)],16,tone="dadfe3")
for s in (-1,1):
    lapel=[(1482,62,77),(1463,63,101),(1445,59,121),(1425,54,97),
           (1420,53,137),(1410,50,131),(1360,41,101),(1290,30,73),(1220,16,44),(1140,0,9)]
    for (z,a,b),(zz,d,e) in zip(lapel,lapel[1:]):
        for k in range(2):
            f=k/2
            def seg(g):
                return (s*(a+(b-a)*g),z),(s*(d+(e-d)*g),zz)
            l,m=seg(f)
            r,n=seg(f+1/2)
            panel("jacket",[l,m,n,r],field(10),[1,.93][k])
        bar("jacket",(s*b,z),(s*e,zz),2.6,field(11),.3)
    panel("shirt",[(s*8,1487),(s*50,1507),(s*66,1464),(s*39,1419)],field(17),"cbd3db")
    panel("shirt",[(s*8,1487),(s*39,1419),(s*24,1440)],field(18),"a8b3c1")

# Cut the diagonal weave at the blade edges. The knot has a different grain.
blade = [(1448,12),(1410,17),(1360,22),(1290,25),(1220,18),(1140,3)]
bib("tie",blade,13,"202944")

def clip_edge(points, edge):
    result = []
    for a,b in zip(points,points[1:]+points[:1]):
        u,v = edge(*a),edge(*b)
        if (u>0)!=(v>0):
            result.append(tuple(x+(y-x)*u/(u-v) for x,y in zip(a,b)))
        if v>0:
            result.append(b)
    return result

for z in range(1133,1480,27):
    for (hi,r),(lo,l) in zip(blade,blade[1:]):
        if hi<z-40 or lo>z+55:
            continue
        for start,end,depth,col in [(0,15,15,'e7e6e1'),(3,12,16,'94303c')]:
            quad = [(-r,hi),(r,hi),(l,lo),(-l,lo)]
            band = clip_edge(quad,lambda x,h:h+1.35*x-z-start)
            band = clip_edge(band,lambda x,h:z+end-h-1.35*x)
            if len(band)>2:
                panel("tie",band,field(depth),col)
bib("tie",[(1486,15),(1467,22),(1440,11)],20,"24283f")
for z,w in [(1452,13),(1467,17),(1480,12)]:
    for width,c,d in [(8,"f2e6de",22),(5,"90273b",23)]:
        bar("tie",(-w,z-w*.32),(w,z+w*.32),width,field(d),c)

# Left breast welt, silver piping and stylised gold NIS crest.
for x in range(76,156,20):
    z=1358+.1*(x-76)
    panel("jacket",[(-x,z),(-x-20,z+2),(-x-20,z-14),(-x,z-16)],field(4),.96)
    bar("jacket",(-x,z),(-x-20,z+2),2,field(5),.24)

def shield(scale,offset,col):
    points=[(-32,39),(0,39),(32,39),(30,-3),(24,-20),(13,-32),
            (0,-41),(-13,-32),(-24,-20),(-30,-3)]
    for i,p in enumerate(points):
        q=points[(i+1)%len(points)]
        panel('badge',[(-123,1317)]+[(-123-x*scale,1317+z*scale) for x,z in [p,q]],field(offset),col)
shield(1,8,"14202b")
shield(.955,10,"e8e9dd")
shield(.89,12,"174339")

def stitch(coords,w=2.1):
    for a,b in zip(coords,coords[1:]):
        bar("badge",(-123-a[0],1317+a[1]),(-123-b[0],1317+b[1]),w,field(16),"f2d28a")

stitch([(-15,12),(-15,26),(-6,12),(-6,26)])
stitch([(0,12),(0,26)],2.6)
stitch([(15,25),(7,26),(6,20),(15,18),(14,12),(6,12)])
stitch([(-19,-2),(-12,-1),(-5,-4),(0,-12),(2,-20),(1,-30)],3.6)
stitch([(0,-12),(-3,-4),(-1,3),(5,7),(11,5),(13,-1),(10,-6),(6,-6),(4,-2),(7,1)],3)
stitch([(13,-1),(19,1)],3)
# Small enamel flag, hoist, sun and eagle.
def rect(x,z,w,h,d,col):
    panel("badge",[(x-w,z+h),(x+w,z+h),(x+w,z-h),(x-w,z-h)],field(d),col)
gold="ffda65"
rect(-81,1410,13,8,15,"e1dcb8")
rect(-81,1410,12,7,16,"00add0")
rect(-71,1410,1,6,17,gold)
panel("badge",[(-82+cos(a*pi/5)*3,1411+sin(a*pi/5)*3) for a in range(10)],field(17),gold)
for s in (-1,1):
    bar("badge",(-82,1406),(-82+s*5.5,1409),1.3,field(17),gold)

for s,side in ((1,"L"),(-1,"R")):
    part("leg."+side)
    def trouser(p,c,a):
        x,y,h=p
        fold=sin(4*a+h*.052)*max(0,1-abs(h-493)/100,1-abs(h-150)/74)
        p[1]+=fold*4
        p[2]+=3*sin(2*a)*fold
        return p,c*(1+.15*fold)*(.86 if abs(sin(a))<.05 else 1)
    loft("trousers",[(92,55,63),(101,58,67),(132,58,63),(148,55,60),(167,59,64),
        (262,57,63),(390,61,70),(458,62,64),(485,68,66),(512,66,72),(547,68,74),
        (674,78,83),(793,87,95),(857,91,99,-6*s),(925,87,93,-9*s),(966,68,70,-9*s)],
        12,s*95,power=.9,adjust=trouser)
    part("shoe."+side)
    # Four load-bearing vertices per foot match the existing gait reference.
    x=s*95
    sole=[(-29,-67),(29,-67),(29,157),(-29,157)]
    floor=[vertex((x+u,v,-2.5),.32) for u,v in sole]
    face(floor[::-1],"shoes")
    for z,w,d,cy,t in [(11,52,138,62,.46),(23,51,137,62,.38),
                       (30,49,135,62,.85),(55,48,129,60,1),(68,45,112,47,.98),
                       (83,43,89,27,.84),(116,42,63,0,.72)]:
        # Start at the heel, follow the outline counter-clockwise.
        ring=[]
        for j in range(16):
            a=(j-6)*pi/8
            u=math.copysign(abs(cos(a))**.7,cos(a))
            v=math.copysign(abs(sin(a))**.7,sin(a))
            ring.append(vertex((x+w*u*(.94+.06*v),cy+d*v,z),t))
        if z==11:
            for j in range(4):
                for k in range(4):
                    i=j*4+k
                    face([floor[j],ring[(i+1)%16],ring[i]],'shoes')
                face([floor[j],floor[(j+1)%4],ring[(j*4+4)%16]],'shoes')
        else:
            bridge(prev,ring,"shoes")
        prev=ring
    face(prev,"shoes",False)

    part("sleeve."+side)
    x=s*225
    def sleeve(p,c,a):
        x,y,h=p
        fold=sin(3*a+.096*h)*max(0,1-abs(h-1130)/112)
        p[1]+=fold*4
        return p,c*(.81+.12*fold)
    loft("jacket",[(866,43,49),(879,44,50),(990,47,56),(1083,51,57),(1104,53,61),
        (1134,52,59),(1157,54,62),(1192,53,61),(1300,58,67),(1380,60,77,-6*s),
        (1420,62,83,-14*s),(1446,53,74,-22*s),(1457,35,50,-32*s),(1461,16,20,-44*s)],10,x,adjust=sleeve)
    loft("shirt",[(850,38,43),(856,39,44),(879,40,46)],10,x,tone="f6f6f3")
    for z in (886,905):
        oval("badge",x+s*43,-7,z,3,6,6,"212631",6,3)
    part("hand."+side)
    loft("skin",[(755,15,31),(771,19,39),(807,21,40),(836,19,31),(870,22,30)],10,x)
    for j,length in enumerate((56,69,74,66)):
        y=-27+j*18
        loft("skin",[(768-length,5,5,-s*(19-j*4),y-3),(774-length,8,7,-s*(19-j*4),y-3),
                     (790-length*.65,10,9,-s*5,y),(778,11,9,0,y)],6,x,tone=(1,.92,.87))
    loft("skin",[(741,6,6,-s*27,41),(750,10,10,-s*26,43),
                 (785,13,14,-s*17,37),(818,11,13,-s*8,23)],8,x)

part("neck")
loft("face",[(1480,49,50),(1526,48,47),(1576,51,47)],12,tone=(.78,.69,.62))
part("head")
# Jaw, cheekbones, eye sockets and nose share a continuous surface.
skull=[(1534,16,29,0,53),(1540,32,54,0,30),(1552,49,69,0,16),(1563,57,78,0,7),
 (1573,62,84,0,3),(1582,66,87),(1593,70,91,0,-4),(1600,73,94,0,-7),
 (1606,75,96,0,-9),(1611,76,97,0,-11),(1622,78,98,0,-12),
 (1631,78,99,0,-12),(1641,77,100,0,-12),(1650,77,100,0,-12),
 (1662,78,100,0,-12),(1680,77,96,0,-14),
 (1723,49,60,0,-16)]
def sculpt(p,c,a):
    x,y,h=p
    if y<0:
        return [x*.94,y*.94,h],(.84,.78,.74)
    if h>1660:
        p[0]*=1-.08*min(1,(h-1660)/35)
        p[1]*=1-.07*min(1,(h-1660)/35)
    def soft(u,v,w,d):
        return exp(-((abs(x)-u)/w)**2-((h-v)/d)**2)
    orbit=soft(32,1635,20,11)
    blush=soft(46,1613,24,16)
    p[1]+=14*soft(0,1621,9,26)+13*soft(0,1608,11,7)+6*soft(10,1604,6,5)
    p[1]+=3*soft(0,1573,20,8)+5*soft(41,1618,20,18)-6*orbit+3*soft(32,1653,20,8)
    t=.97-.20*orbit-.18*soft(2,1599,17,4)-.18*soft(0,1535,52,9)-.13*soft(45,1672,70,15)
    return p,(t,t*(.96-.15*blush),t*(.93-.13*blush))
loft("face",skull,32,power=.86,adjust=sculpt)
for s in [-1,1]:
    oval("face",s*77,-3,1617,12,15,26,(.94,.8,.74),9)
    oval("face",s*81,6,1619,7,9,16,(.7,.5,.44),7,3)
    oval("face",s*9,94,1604,6.8,6,5,(.94,.82,.75),6,4)
    oval("features",s*8,99.2,1602,3.6,1.1,1.7,"693c31",6,3)
    # Almond eye, shaded iris and narrow upper lid. The highlight is a single triangle.
    def eye(x,z):
        return 85.4-(abs(x)-30)*.32-((abs(x)-31)/8)**2
    shape=[(17,1634),(22,1638),(30,1640),(39,1639),(46,1636),(40,1632),(31,1630),(23,1631)]
    for i,a in enumerate(shape):
        panel("features",[(31*s,1635),(a[0]*s,a[1]),(shape[(i+1)%8][0]*s,shape[(i+1)%8][1])],eye,"cbbdb0")
    for r,col,offset in [(5.3,"38231b",.8),(3,"191417",1.4)]:
        panel("features",[(s*(31+r*cos(i*pi/6)),1635+r*sin(i*pi/6)) for i in range(12)],
              lambda x,z:eye(x,z)+offset,col)
    oval("features",31*s+1.6,eye(31*s+1.6,1637)+1.9,1637,1,.6,1,"f3e6d6",5,3)
    for a,b in zip(shape[:4],shape[1:5]):
        bar("features",(s*a[0],a[1]),(s*b[0],b[1]),2,lambda x,z:eye(x,z)+1.7,"41271f")
    panel("features",[(s*x,z) for x,z in [(14,1650),(17,1655),(37,1657),(46,1656),(53,1650),(42,1652),(28,1652)]],
          lambda x,z:93-.0065*x*x,"3e2d26")
for s in (-1,1):
    panel("features",[(s*x,z) for x,z in [(0,1576),(6,1578),(22,1573),(0,1572)]],
        lambda x,z:91.2-.0045*x*x,"a85c50")
    panel("features",[(s*x,z) for x,z in [(0,1572),(21,1573),(10,1568),(0,1567)]],
        lambda x,z:90.9-.004*x*x,"c47c6b")
    bar("features",(0,1572.5),(s*22,1573.5),1.6,lambda x,z:92-.004*x*x,"683830")

# Comb the hair from a shallow part, leaving the forehead and ears clear.
def hair_point(a,f):
    u,v=sin(a),cos(a)
    edge=1.31+.84*(1-v)+.18*exp(-((v-.22)/.14)**2)
    edge+=.045*sin(9*a)+.022*cos(17*a)
    t=edge*f
    wave=sin(14*a+3*f)
    d=1+.016*wave
    return (91*u*sin(t)*d-9*(1-f),-14+115*v*sin(t)*d,1650+110*cos(t)+2*wave)
old=None
for j in range(9):
    f=.035+j*.120625
    ring=[vertex(hair_point(i*pi/15,f),.58+.32*sin(2.8*f)+.085*sin(14*i*pi/15+3*f)) for i in range(30)]
    if old:
        bridge(old,ring,'hair')
    else:
        face(ring[::-1],"hair")
    old=ring
face(old,"hair")
for j in range(16):
    a=(j-7.5)*.16
    side=-1 if a<-.36 else 1
    old=None
    for k in range(5):
        t=k/4
        angle=a-.32*side*(1-t)
        f=.46+t*(.55+.079*cos(13*a)+.05*sin(7*a))
        strand=[]
        for i in [-1,0,1]:
            x,y,z=hair_point(angle+i*(.115*(1-t*t)+.008),f)
            r=sin(pi*t)*(10 if i==0 else 2)+1.5
            strand.append(vertex((x+r*sin(angle),y+r*cos(angle),z+r*(1-t)),(.68+.29*(1-abs(i)))*(.87+.13*cos(j*3))))
        if old: bridge(old,strand,'hair',False)
        old=strand
