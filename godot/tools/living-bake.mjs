// Living School colour bake from the supplied dist/living-school.html. Offline only.
export function prepareSoftLight(data, count, room, shots) {
  const pos = new Float32Array(data, 16, count * 4);
  const pixels = new Uint8ClampedArray(data, 16, count * 16);
  const lamps = shots[room].lamps;
  function pool(x,z,id,sx,sz) {
    const dx = (x - lamps[id * 3]) * sx, dz = (z - lamps[id * 3 + 2]) * sz;
    const f = Math.max(0, 1 - dx * dx - dz * dz);
    return f * f;
  }
  function ramp(t) { return t<=0 ? 0 : t>=1 ? 1 : t*t*(3-2*t); }
  for (let j = 0, k = 12; j < pos.length; j += 4, k += 16) {
    const x = pos[j], y = pos[j + 1], z = pos[j + 2], kind = pixels[k + 3];
    let r = pixels[k], g = pixels[k+1], b = pixels[k+2];
    const luma = .24*r + .67*g + .09*b;
    const toe = 1 - ramp((luma - 11)/55);
    let gain=1, neutral=0, red=1, green=1, blue=1, warm=0;
    if (kind === 8) {
      // Atrium filament cluster, distinct from the fluorescent gallery.
      red=1.05; green=1.03; blue=.98;
    } else if (kind === 7) {
      neutral=.65;
      gain=.76+.36*ramp((luma-72)/53);
      red=1.018; blue=.98;
    } else if (room === 0) {
      const pendant=pool(x,z,1,.255,.28);
      const desk=pool(x,z,2,.235,.373);
      const sidelight=pool(x,z,3,.36,.39);
      const hit=Math.max(pendant,desk)*(1-.47*ramp((y-1)*.5));
      gain=.96+.24*hit+.18*sidelight;
      neutral=.24; red=1.015; blue=.99;
      warm=12*hit*ramp((luma-10)/100);
    } else if (room === 1) {
      // The real corridor's diagonal 60 cm recessed square diffusers.
      const side=(x-z)*.70710678;
      const key=pool(x,z,1,.266,.266);
      const echo=pool(x,z,2,.30,.30);
      const reach=pool(x,z,3,.257,.257);
      const beam=Math.max(key,echo*.82,reach*.74);
      const row=(x+z)*.70710678;
      // Nine actual square diffusers at 2.4 m centres, including the
      // intervening fittings between the three moving specular highlights.
      if(Math.abs(y-1.387)<.0016 && kind===0 && Math.abs(side-.54)<.31 && row>5&&row<24.9) {
        pixels[k]=255; pixels[k+1]=251; pixels[k+2]=242;
        continue;
      }
      // Retain the existing green-grey enamel without a whole-scene wash.
      gain=(.94+.22*beam)*(.90+.10*ramp((y+1.6)*.5));
      neutral=.52; red=1.02; blue=.98;
      // Inside face of the two corridor walls, never the dark rooms through
      // the transoms. Allow the overlapping square pools to travel down
      // the tiles and soften where the corridor opens into the unlit return.
      if(kind!==1 && Math.abs(side)<1.84 && row>0 && row<26) {
        const path=ramp((1.84-Math.abs(side))*4.6)*ramp(row*.65)*(1-ramp((row-22)*.25));
        const delta=row-5.34-2.4*Math.round((row-5.34)/2.4);
        const spill=path*(1-.14*delta*delta)*ramp((luma-20)/50);
        const tile=kind===2&&y< -1.55;
        const plaster=ramp((y+.25)*1.8)*(1-ramp((y-.54)*2));
        gain+=spill*(tile?.24:(.10+.085*plaster)*(1-.58*ramp((y-.65)*1.38)));
        warm=spill*(tile?8:5*plaster);
      }
    } else if (room === 2) {
      // Warm end-line spill, separated by a dark interval of varnished court.
      const court=pool(x,z,1,.121,.19);
      const end=pool(x,z,4,.13,.205);
      const dx=(x-32.2)*.178, dz=(z-10.6)*.20;
      const hoop=Math.max(0,1-dx*dx-dz*dz);
      // Keep the court lines legible after dusk without lighting the windows.
      gain=.96+.21*court+.16*end+.24*hoop*hoop+(y< -1.5?.09*(1-court):0);
      neutral=.26; red=1.02; blue=.98;
      warm=y< -1.5?10*court:0;
      // The varnish catches the first powered fitting directly above the
      // entry. The central bank washes the court, not the windows behind it.
      if(kind===0 && x<33.5 && z<23.84 && x> -2.65 && z> -2.05) {
        const near=pool(x,z,0,.131,.157);
        const middle=pool(x,z,2,.112,.139);
        const bank=Math.max(near,court,middle,end,pool(x,z,3,.124,.15),pool(x,z,5,.124,.153));
        const wash=ramp((luma-25)/47)*(1-.6*ramp((y-2.9)*.51));
        gain+=wash*(.14+.20*bank);
        warm+=wash*(2.+6.*near+4.*middle);
      }
    } else if (room === 3) {
      const landing=pool(x,z,3,.34,.36)*(1-ramp((y+1.6)/1.8));
      // The upper landing (-.49 m) borrows a little warmth from lamp 0.
      // Stop above the lower landing; preserve its existing pool and shadow.
      const upper=pool(x,z,0,.174,.202)*ramp((x-1.7)*.86)*ramp((y+1.4)*1.14)*(1-ramp((y-.5)*.72));
      gain=.94+(kind===2?.075:0)+.24*landing+.10*upper;
      neutral=.20;
      warm=14*upper*ramp(luma/65);
      // Leave the lower pool alone. Wrap the open stair and upper plaster,
      // not the window at the top of the next flight or the closed hall.
      if((kind===0||kind===2)&&y> -2.7) {
        const stair=pool(x,z,0,.216,.244)*ramp((y+2.7)*1.16);
        gain+=stair*(kind===2?.15:.18)*ramp((luma-16)/62);
        warm+=6*stair*ramp(luma/88);
      }
    } else {
      // The existing aisle lamp picks out two empty chairs in the darkness.
      const aisle=pool(x,z,0,.256,.432), rear=pool(x,z,1,.195,.282);
      // The empty rows stay darker than the two seats under the aisle lamp.
      gain=.96+.24*aisle+.20*rear;
      neutral=.24;
      warm=kind===6?11*aisle:0;
      // Ceiling bounce on the empty rows. Leave metal feet, rear openings
      // and the spaces between seat backs naturally dark.
      if((kind===0||kind===3||kind===6)&&x>0&&x<18.25&&z> -11.18&&z<6.7) {
        const house=Math.max(pool(x,z,0,.174,.179),pool(x,z,1,.176,.174),
                             pool(x,z,2,.154,.18),pool(x,z,3,.169,.154));
        const bounce=ramp((luma-8)/33)*(1-.46*ramp((y-2)*.47));
        gain+=bounce*(.17+.16*house);
        warm+=bounce*(3+5*house);
      }
    }
    // Soft highlight shoulder for occupied surfaces only; luminous
    // diffusers and bulbs keep their own original highlight range.
    if (kind<7) {
      const peak=Math.max(r,g,b)*gain;
      if (peak>184) gain*=(184+68*(peak-184)/(68+peak-184))/peak;
    }
    pixels[k]   = (r+(luma-r)*neutral)*gain*red   + warm     + 7.5*toe;
    pixels[k+1] = (g+(luma-g)*neutral)*gain*green + .65*warm + 8.*toe;
    pixels[k+2] = (b+(luma-b)*neutral)*gain*blue  + .35*warm + 8.5*toe;
  }
}
