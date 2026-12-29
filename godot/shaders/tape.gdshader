shader_type canvas_item;
void fragment(){
	float a=sin((FRAGCOORD.y+TIME*3.0)*3.14159);
	float band=sin(UV.y*97.0-TIME*1.8);
	COLOR=vec4(0.11,0.16,0.15,0.024+0.018*a+0.006*band);
}
