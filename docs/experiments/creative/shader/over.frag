precision highp float;
uniform sampler2D uIn;
uniform sampler2D uOverlay;
uniform vec2 uRes;

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 base = texture2D(uIn, uv);
  vec4 ink = texture2D(uOverlay, uv);
  gl_FragColor = ink + base * (1.0 - ink.a);
}
