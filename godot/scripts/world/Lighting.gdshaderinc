// RC07 floor receivers and the r2 directional field. The data maps are linear.
// The material library is shared across zones. Drawer, frame and leaf finishes
// carry their roughness, metalness, emission and surface type in CUSTOM0.
uniform sampler2D paint : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D floor_1 : filter_linear, repeat_disable;
uniform sampler2D floor_2 : filter_linear, repeat_disable;
uniform sampler2D floor_3 : filter_linear, repeat_disable;
uniform sampler3D energy_field : filter_linear, repeat_disable;
uniform sampler2D evening : filter_linear, repeat_disable;
uniform sampler2D panel_atlas : filter_linear_mipmap, repeat_disable;
uniform bool reflections = true;
uniform float bake_max = 3.9417;
uniform vec4 disturbance = vec4(0.0);
varying vec3 rest_position;
varying vec3 world_normal;
varying vec4 finish;
varying float transom;
uniform bool power_305 = false;
uniform bool mirrored = false;
uniform vec4 doorway = vec4(0.0);
#include "res://scripts/world/Display.gdshaderinc"

void vertex() {
	rest_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	world_normal = MODEL_NORMAL_MATRIX * NORMAL;
	finish = CUSTOM0;
	float y = rest_position.y;
	float h = y - (y < 3.3 ? 0.0 : (y < 7.4 ? 3.55 : 7.65));
	transom = smoothstep(1.94,2.14,h)*(1.0-smoothstep(2.95,3.35,h));
}

float physics_room(vec2 xz) {
	float u = xz.x-xz.y;
	float v = xz.x+xz.y;
	return step(-20.99,u)*step(u,-9.35)*step(37.61,v)*step(v,67.74);
}

vec3 soft_floor(sampler2D receiver, vec2 uv) {
	vec2 d = vec2(0.0094,0.0125);
	vec4 a = texture(receiver,uv+vec2(d.x,0.0));
	vec4 b = texture(receiver,uv-vec2(d.x,0.0));
	vec4 c = texture(receiver,uv+vec2(0.0,d.y));
	vec4 e = texture(receiver,uv-vec2(0.0,d.y));
	return (a.rgb*a.rgb*a.a+b.rgb*b.rgb*b.a+c.rgb*c.rgb*c.a+e.rgb*e.rgb*e.a)/max(0.001,a.a+b.a+c.a+e.a);
}

float footprint(vec3 p, vec3 ray, float h, vec2 tile, float rough, float grazing, float top) {
	if (ray.y < 0.025 || h < p.y) { return 0.0; }
	float travel = (h-p.y)/ray.y;
	vec2 hit = p.xz + ray.xz*travel;
	float enabled = h == 6.8 ? 1.0-0.94*physics_room(hit) : 1.0;
#ifdef PANE
	if (travel>19.0) { return 0.0; }
	vec2 uv = (hit-vec2(4.0,0.0))/vec2(128.0,96.0);
	if (any(lessThanEqual(uv,vec2(0.0))) || any(greaterThanEqual(uv,vec2(1.0)))) {return 0.0;}
	vec2 panel = textureLod(panel_atlas,(uv+tile)/vec2(3.0,2.0),0.0).rg;
	return enabled*mix(panel.r,panel.g,0.54*top)*(1.0-smoothstep(9.0,19.0,travel));
#else
	if (travel>22.0) {return 0.0;}
	float spread = max(travel*max(0.05,rough)*0.16,0.25);
	vec2 along = normalize(ray.xz+vec2(0.00001));
	vec2 offset = along*0.58*spread*(1.0+3.0*grazing*grazing);
	float lod = log2(spread*5.0);
	float sum = 0.0;
	for (int i=0;i<2;i++) {
		vec2 spot = hit + (i==0 ? -offset : offset);
		vec2 uv = (spot-vec2(4.0,0.0))/vec2(128.0,96.0);
		if (all(greaterThanEqual(uv,vec2(0.0))) && all(lessThanEqual(uv,vec2(1.0)))) {
			sum += textureLod(panel_atlas,(clamp(uv,0.002,0.998)+tile)/vec2(3.0,2.0),lod).g;
		}
	}
	return 0.5*sum*enabled*(1.0-smoothstep(12.1,22.0,travel));
#endif
}

float ceiling_panels(vec3 p,vec3 ray,float rough,float g,float top) {
	if (p.y<2.95) {return footprint(p,ray,3.0,vec2(0.0),rough,g,top);}
	float energy = footprint(p,ray,9.35,vec2(1.0),rough,g,top);
	if (p.y>=7.25) {return max(energy,footprint(p,ray,11.0,vec2(2.0,1.0),rough,g,top));}
	return max(energy,max(footprint(p,ray,6.6,vec2(1.0,0.0),rough,g,top),
		footprint(p,ray,6.8,vec2(2.0,0.0),rough,g,top)));
}

// World-space evening field, following after-hours-field.js. No camera filter.
vec3 evening_light(vec3 p, vec3 n, vec3 diffuse, vec3 light, int role, float clock) {
	float layer = p.y < 3.35 ? 0.0 : (p.y<7.5 ? 1.0 : 2.0);
	vec2 uv = clamp(p.xz/vec2(140.0,98.0),0.0015,0.9985);
	vec4 field = texture(evening,vec2(uv.x,(uv.y+layer)/3.0));
	float loss = disturbance.w*(1.0-smoothstep(0.65,2.65,length(p.xz-disturbance.xz)))
		*(1.0-smoothstep(2.95,3.42,abs(p.y-disturbance.y)));
	if (role==4 || role==5) {
		return light*mix(vec3(1.10,1.09,1.02),vec3(0.29,0.36,0.44),field.b*0.92)*(1.0-0.95*loss);
	}
	if (role==6) {return light*vec3(2.25,1.65,1.15);}
	if (role==8) {return light;}
	float bay = smoothstep(-0.78,0.65,sin(p.z*0.62+p.x*0.34));
	float pool = field.r*(1.0-field.b*0.87)*(0.55+0.53*bay);
	float door = doorway.w*(1.0-smoothstep(0.45,3.15,distance(p,doorway.xyz)));
	float up = max(0.0,n.y);
	float room = field.b;
	vec3 indirect = mix(vec3(0.164,0.209,0.29),vec3(0.079,0.12,0.196),room);
	vec3 white = mix(vec3(0.99,1.04,1.025),vec3(1.21,1.01,0.77),0.5+0.5*sin(0.46*p.x+0.32*p.z));
	vec3 wash = indirect+white*pool*(0.56+0.16*up)*(1.0-0.46*max(0.0,-n.y));
	wash += vec3(0.028,0.082,0.163)*field.g;
	float sash = (p.x+p.z)*0.707107+p.y*0.49;
	float aperture = 1.0-smoothstep(0.29,0.43,abs(fract(sash*0.47)-0.5));
	float bars = smoothstep(0.038,0.082,abs(fract(sash*0.94)-0.5));
	float beam = field.g*room*aperture*bars*(1.0-smoothstep(0.18,0.64,fwidth(sash)));
	wash += vec3(0.26,0.43,0.61)*beam*(0.14+up);
	if (p.z>74.8 && p.x>117.45 && p.y<7.3) {
		vec2 stage=(p.xz-vec2(120.7,83.85))*vec2(0.33,0.187);
		wash=wash*vec3(0.55,0.59,0.69)+vec3(1.78,1.08,0.48)*exp2(-dot(stage,stage)*1.65)*(0.16+0.84*up)+vec3(0.037,0.046,0.057);
	}
	if (p.z>70.0 && p.x<35.55 && p.y<7.3) {
		wash=wash*vec3(0.78,0.93,1.06)+vec3(0.067,0.109,0.146)*(1.0-smoothstep(70.0,83.0,p.z));
	}
	if (p.y>7.46 && p.x<43.9 && p.z<44.1) {wash+=room*vec3(0.23,0.255,0.296);}
	wash+=vec3(0.92,0.69,0.41)*door+room*(vec3(0.032,0.038,0.042)+up*vec3(0.027,0.047,0.068));
	wash+=room*field.r*vec3(0.095,0.061,0.039)+field.g*room*up*vec3(0.09,0.15,0.22);
	vec2 atrium=p.xz-vec2(70.86,44.76);
	wash+=vec3(1.13,0.70,0.30)*max(0.0,1.0-dot(atrium,atrium)*0.009)*(1.0-smoothstep(7.15,7.6,p.y));
	if (role==7) {
		float u=p.x*0.71+p.z*0.69;
		float rib=abs(fract(u*8.4+0.025*sin(clock*0.56+u))-0.5);
		float weave=(1.0-smoothstep(0.005,0.046,rib))*(1.0-smoothstep(0.015,0.063,fwidth(u)));
		wash*=vec3(0.63,0.72,0.81)*(0.61+0.39*smoothstep(3.6,6.45,p.y));
		wash+=vec3(0.19,0.26,0.32)*weave*field.g;
	}
	if ((role>=10 && role<=15)||role==19) {wash*=1.0-0.61*field.a;}
	vec3 result=light*wash*(1.0-0.74*loss)+diffuse*vec3(0.008,0.013,0.021)*room*(0.35+up);
	if (power_305 && p.y>=7.64 && abs(p.z-p.x)*0.7071<=3.86 && (p.x+p.z)*0.7071>=51.34 && (p.x+p.z)*0.7071<=58.50) {
		result+=diffuse*vec3(0.19,0.166,0.124)*room;
	}
	return result;
}

void fragment() {
	vec3 p = rest_position;
	vec3 n = normalize(world_normal)*(FRONT_FACING ? 1.0 : -1.0);
	vec3 eye = normalize(CAMERA_POSITION_WORLD-p);
	vec3 ray = reflect(-eye,n);
	float grazing = 1.0-clamp(abs(dot(eye,n)),0.0,1.0);
	int role = int(round(finish.a*255.0));
	vec2 coord = mirrored ? 1.0-abs(mod(UV,2.0)-1.0) : UV;
	vec3 base = linear_sample(texture(paint,coord).rgb)*COLOR.rgb*COLOR.rgb;
	if (role==1 || role==2) {
		vec2 grid=p.xz/0.60;
		if (role==2) {grid=vec2(grid.x-grid.y,grid.x+grid.y)*0.707107;}
		vec2 grad=max(fwidth(grid),vec2(0.0001));
		vec2 line=1.0-smoothstep(vec2(0.0),grad+0.012,0.5-abs(fract(grid)-0.5));
		base*=1.0-max(line.x,line.y)*(1.0-smoothstep(0.05,0.3,max(grad.x,grad.y)))*0.3;
	}
	vec3 diffuse=base*(1.0-finish.g);
	vec3 specular=mix(vec3(0.04),base,finish.g);
	float rough=clamp(finish.r,0.0525,1.0);
	vec3 hemi=mix(vec3(0.25818,0.19807,0.14996),vec3(0.77582,0.73046,0.65837),0.5+0.5*n.y);
	vec3 indirect=diffuse*hemi*(0.22/3.14159265);
	vec3 spec=vec3(0.0);
	vec3 emission=base*finish.b*2.5;
	bool floor_mat=role>=10 && role<=15;
	float lab=physics_room(p.xz)*(1.0-smoothstep(-11.16,-9.43,p.x-p.z))*step(3.56,p.y)*step(p.y,6.87);
	bool field_lit=role!=3 && role!=4 && role!=5 && role!=9 && role!=18 && role!=20;
	if (role==4 || role==5) {
		emission=vec3(1.0,0.97345,0.93011)*finish.b*2.5;
		if (role==5 && p.y>6.74 && p.y<6.85) {emission*=1.0-0.94*physics_room(p.xz);}
	} else if (role==6) {
		emission=vec3(1.0,0.53,0.17)*2.2;
	} else if (role==8) {
		emission=power_305 ? vec3(1.0,0.93869,0.84687)*2.6 : vec3(0.0);
	}
#ifndef PANE
	if (floor_mat) {
		vec2 uv=(p.xz-vec2(4.0,0.0))/vec2(128.0,96.0);
		if (all(greaterThan(uv,vec2(0.0))) && all(lessThan(uv,vec2(1.0)))) {
			vec4 area=p.y<2.1?texture(floor_1,uv):(p.y<7.3?texture(floor_2,uv):texture(floor_3,uv));
			vec3 r=area.rgb*area.rgb*bake_max;
			r=r/(1.0+r*0.34);
			if (role==12) {r*=1.0-0.24*lab;}
			indirect=mix(indirect,base*(vec3(0.036,0.034,0.031)+r*0.133),smoothstep(0.25,0.88,area.a));
		}
	} else if (role==3) {
		vec3 delta=p-vec3(70.86,5.2,44.76);
		indirect+=diffuse*(vec3(0.126,0.116,0.105)+vec3(0.28,0.245,0.20)/(1.0+dot(delta,delta)*0.034))*0.88;
	} else if (field_lit) {
		vec2 uv=(p.xz+n.xz*0.24-vec2(4.0,0.0))/vec2(128.0,96.0);
		vec4 area=vec4(0.0);
		bool upper=false;
		if (all(greaterThan(uv,vec2(0.0))) && all(lessThan(uv,vec2(1.0)))) {
			area=p.y<3.3?texture(floor_1,uv):texture(floor_2,uv);
			if (p.y>=7.4) {
				vec4 third=texture(floor_3,uv);
				upper=third.a>0.25;
				if (upper) {area=third;}
			}
		}
		vec3 energy=area.rgb*area.rgb*bake_max;
		if (n.y>0.5 && area.a>0.25) {
			vec3 around=upper?soft_floor(floor_3,uv):(p.y<3.3?soft_floor(floor_1,uv):soft_floor(floor_2,uv));
			energy=mix(energy,around*bake_max,0.6);
		}
		float y=dot(energy,vec3(0.2126,0.7152,0.0722));
		vec3 bounce=mix(vec3(y),energy,0.42)*(0.133/(1.0+0.28*y))*(1.0-0.18*lab);
		float height=p.y-(p.y<3.3?0.0:(upper?7.65:3.55));
		vec2 tile=p.y<3.3?vec2(0.0):(p.y<7.4?vec2(1.0,0.0):(upper?vec2(2.0,1.0):vec2(1.0)));
		vec2 panel_uv=(p.xz+n.xz*0.30-vec2(4.0,0.0))/vec2(128.0,96.0);
		float pool=textureLod(panel_atlas,(clamp(panel_uv,0.002,0.998)+tile)/vec2(3.0,2.0),2.0).g*(1.0-0.6*lab);
		float reach=n.y<-0.5?1.15:smoothstep(0.9,2.8,height);
		float coverage=smoothstep(0.15,0.88,area.a);
		vec3 fill=bounce*(0.66+0.22*n.y)*coverage;
		vec3 ambient=(vec3(0.050,0.049,0.047)+fill)*mix(0.76,1.0,smoothstep(0.0,0.34,height));
		indirect=max(indirect,diffuse*(ambient+fill*min(pool*reach*2.8,0.75)));
		float face=0.64+0.36*max(n.y,0.0);
		if (finish.g>0.01) {
			float seam=ray.y-0.42;
			face=0.48+0.7*max(ray.y,0.0)+(1.0-rough)*finish.g*(2.6+3.0*pool)*exp2(-seam*seam*48.0);
		}
		spec+=specular*(vec3(0.059,0.056,0.052)+bounce*coverage*0.67)*face;
	}
#endif
	if (field_lit) {
		vec4 probe=texture(energy_field,(p.xzy+n.xzy*0.38)/vec3(140.8,96.0,12.0));
		vec2 strength=probe.rg*probe.rg*1.23;
		vec2 moment=(probe.ba*255.0-128.0)/126.0;
		vec3 incident=normalize(vec3(moment.x,0.68,moment.y));
		vec3 light=(strength.x*vec3(1.0,0.988,0.962)+strength.y*vec3(1.45,1.0,0.58))*(1.0-0.44*lab);
		vec3 flux=light/(vec3(0.39)+light);
		float gloss=1.0-rough;
		float lobe=pow(max(dot(ray,incident),0.0),5.0+gloss*gloss*45.0);
		indirect*=vec3(1.08,1.09,1.10);
		indirect+=diffuse*flux*(0.18+0.02*n.y+0.44*max(0.0,dot(n,incident)));
		spec+=flux*(specular*(0.23+lobe*(0.48+gloss))+pow(grazing,4.0)*0.075*gloss);
	}
#ifndef PANE
	if (power_305 && role!=8 && p.y>=7.64 && p.y<=11.0) {
		vec2 local=vec2(p.x+p.z,p.z-p.x)*0.70710678;
		float edge=local.x<52.26?3.115:(local.x>58.06?3.475:3.86);
		if (local.x>=51.34 && local.x<=58.50 && local.y>=-3.35 && local.y<=edge) {
			vec2 grid=(local-vec2(54.815,0.25))/vec2(2.21,2.308);
			vec2 delta=(clamp(floor(grid+0.5),-1.0,1.0)-grid)*vec2(2.21,2.308);
			float falloff=1.0/(1.0+0.38*dot(delta,delta));
			vec3 lamp=vec3(1.0,0.972,0.907)*(0.19+0.10*falloff+max(n.y,0.0)*(0.29+0.18*falloff));
			indirect+=diffuse*lamp;
			spec+=specular*lamp*0.3;
		}
	}
#endif
	vec3 light_out=indirect+spec+emission;
#ifdef PANE
	// Tinted bulbs have their own emissive factor, independent of glass paint.
	if (role==20) { light_out+=vec3(0.65,0.455,0.2665)*0.41-emission; }
	float top=role==16?transom*smoothstep(0.78,0.98,1.0-abs(n.y)):0.0;
	float panel=reflections && role<18?ceiling_panels(p,ray,rough,grazing,top):0.0;
	float g=pow(grazing,3.0);
	ALPHA=role>=18?COLOR.a:mix(min(0.75,COLOR.a+panel*(0.16+0.2*g)),0.923+0.045*g,top);
	light_out=mix(light_out,light_out*0.77+vec3(0.0078,0.0076,0.0073)*(1.0+0.24*g),top);
	light_out+=vec3(1.0,0.98,0.95)*panel*mix(0.22+0.2*g,0.085+0.12*g,top);
#else
	if (reflections && role>=10 && role<=14) {
		float panel=ceiling_panels(p,ray,rough,grazing,0.0);
		panel*=smoothstep(0.045,0.145,dot(indirect,vec3(1.0))/max(0.001,dot(diffuse,vec3(1.0))));
		float gloss=role==10?1.0:(role==11?0.87:(role==14?0.66:0.45));
		light_out+=vec3(1.0,0.98,0.95)*min(0.155,panel*(0.092+0.908*pow(grazing,5.0))*gloss*1.7);
	}
	light_out=evening_light(p,n,diffuse,light_out,role,TIME);
#endif
	ALBEDO=display_color(light_out);
}
