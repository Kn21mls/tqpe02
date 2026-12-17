shader_type canvas_item;
uniform float depth=1.0;
void fragment(){
	float edge = 1.0-smoothstep(-0.03,0.56,UV.x);
	float band = pow(abs(2.0*UV.y-1.0),5.0);
	COLOR = vec4(0.019,0.036,0.038,depth*min(0.92,0.78*edge+band*0.44));
}
