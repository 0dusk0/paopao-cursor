import { preparePaopaoFrame } from './paopao_frame.js';

export function supportsDesktopShader(gl) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
  return !!renderer && !/SwiftShader|llvmpipe|softpipe|WARP|Microsoft Basic|software rasterizer/i.test(renderer);
}

const VERT_SRC = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

uniform vec2  uResolution;
uniform vec2  uCenter;
uniform float uPxPerUnit;
uniform float uInvPxPerUnit;

uniform int   uExpr;
uniform float uEyeOpen;
uniform vec2  uLook;
uniform float uBlush;
uniform float uBounceY;
uniform float uLongAmt;
uniform float uSpineBend;
uniform float uMasterAlpha;
uniform float uOutlineScale;
uniform float uStickerBorder;
uniform float uGroundShadow;
uniform vec4 uShadowPlane;
uniform vec4 uShadowShape;
uniform float uEnableFx;
uniform float uLit;
uniform float uInkPx;
uniform float uStickerPx;
uniform float uReachWorld;

uniform mat3  uLocalToCam;
uniform mat3  uCamToLocal;
uniform float uCamDist;
uniform vec3  uCamOriginLocal;
uniform vec3  uCamOriginQ;
uniform vec3  uRootOffsetCam;
uniform vec3  uRayDirLocal;
uniform vec3  uLightDirLocal;
uniform vec3  uScaleInv;
uniform float uStepScale;
uniform vec2  uWaistRot;

uniform vec3  uHeadRad;
uniform vec3  uPHead;
uniform vec4  uBodyA[3];
uniform vec4  uBodyB[3];

uniform vec4  uHornLA[3];
uniform vec4  uHornLB[3];
uniform vec4  uHornRA[3];
uniform vec4  uHornRB[3];
uniform float uHornForkK;

uniform mat3  uRightBeadBasis;
uniform vec3  uRightBeadCenter;
uniform mat3  uLeftCordBasis;
uniform vec3  uLeftCordCenter;
uniform mat3  uLeftTagBasis;
uniform vec3  uLeftTagAnchor;
uniform vec3  uBeadCenter;
uniform vec4  uKnotA;
uniform vec4  uKnotB;
uniform vec4  uLinkCordA;
uniform vec4  uLinkCordB;

uniform vec3  uFootC[4];
uniform vec3  uFootR[4];

uniform vec3  uTailAnchor;
uniform mat3  uTailBasis;
uniform vec4  uTailA[4];
uniform vec4  uTailB[4];

uniform int   uNumSpikes;
uniform vec4  uSpikeP01[4];
uniform vec4  uSpikeP2B[4];
uniform vec3  uSpikeMeta[4];

uniform vec4  uPartSph[7];
uniform vec4  uAllSph;

uniform vec4  uTrailInfo;
uniform vec4  uTrailAxes;
uniform vec4  uFxVals;
uniform vec3  uFxExtra;
uniform vec3  uPillow;

uniform vec3  uBodyBase;
uniform vec3  uBodyLit;
uniform vec3  uBodyShad;
uniform vec3  uAccentBase;
uniform vec3  uAccentLit;
uniform vec3  uAccentShad;
uniform vec3  uAccentSwirl;
uniform vec3  uEyeColTop;
uniform vec3  uEyeColBot;
uniform vec3  uBrowFill;
uniform vec3  uBrowEdge;
uniform vec3  uOutlineCol;
uniform vec3  uInkCol;
uniform vec3  uStickerCol;
uniform float uUseCustomBody;
uniform float uUseCustomAccent;
uniform float uUseCustomEye;
uniform float uBgOpaque;
uniform vec3  uBgColor;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

float sdEllipsoid(vec3 p, vec3 r) {
  vec3 a = p / r;
  float k0 = length(a);
  if (k0 < 1e-6) return -min(r.x, min(r.y, r.z));
  float k1 = length(a / r);
  return k0 * (k0 - 1.0) / max(k1, 1e-12);
}

float sdCap(vec3 p, vec4 ca, vec4 cb) {
  vec3 pa = p - ca.xyz;
  vec3 ba = cb.xyz - ca.xyz;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h) - mix(ca.w, cb.w, h);
}

vec2 sdCapT(vec3 p, vec4 ca, vec4 cb) {
  vec3 pa = p - ca.xyz;
  vec3 ba = cb.xyz - ca.xyz;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return vec2(length(pa - ba * h) - mix(ca.w, cb.w, h), h);
}

float sdDorsal(vec3 p, vec4 p01, vec4 p2b, vec3 meta) {
  vec2 a = p01.xy, b = p01.zw, c = p2b.xy;
  vec2 e0 = b - a, e1 = c - b, e2 = a - c;
  vec2 v0 = vec2(p.z, p.y) - a;
  vec2 v1 = vec2(p.z, p.y) - b;
  vec2 v2 = vec2(p.z, p.y) - c;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / max(dot(e0, e0), 1e-6), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / max(dot(e1, e1), 1e-6), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / max(dot(e2, e2), 1e-6), 0.0, 1.0);
  float s = (e0.x * e2.y - e0.y * e2.x) >= 0.0 ? 1.0 : -1.0;
  float dMin = min(dot(pq0, pq0), min(dot(pq1, pq1), dot(pq2, pq2)));
  float cMin = min(s * (v0.x * e0.y - v0.y * e0.x), min(s * (v1.x * e1.y - v1.y * e1.x), s * (v2.x * e2.y - v2.y * e2.x)));
  float d2 = (cMin < 0.0 ? 1.0 : -1.0) * sqrt(dMin);
  float h = clamp((p.y - meta.x) * meta.y, 0.0, 1.0);
  float wx = abs(p.x) - (p2b.z + p2b.w * h);
  return length(max(vec2(d2, wx), 0.0)) + min(max(d2, wx), 0.0) - meta.z;
}

float sdTorusY(vec3 p, float R, float r) {
  vec2 q = vec2(length(p.xz) - R, p.y);
  return length(q) - r;
}

float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

float sdBeadRing13(vec3 p, float ringR, float beadR) {
  float ang = (abs(p.x) + abs(p.z) < 1e-6) ? 0.0 : atan(p.z, p.x);
  float idx = floor(ang * (13.0 / TAU) + 0.5);
  float a = idx * (TAU / 13.0);
  vec3 c = vec3(ringR * cos(a), 0.0, ringR * sin(a));
  return length(p - c) - beadR;
}

float sdBeadRing9(vec3 p, float ringR, float beadR) {
  float ang = (abs(p.x) + abs(p.z) < 1e-6) ? 0.0 : atan(p.z, p.x);
  float idx = floor(ang * (9.0 / TAU) + 0.5);
  float a = idx * (TAU / 9.0);
  vec3 c = vec3(ringR * cos(a), 0.0, ringR * sin(a));
  return length(p - c) - beadR;
}

float sdSeg2D(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

float sdTaperedSeg2D(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}

float sdArc2D(vec2 p, vec2 c, float r, float a0, float a1) {
  vec2 q = p - c;
  float a = (abs(q.x) + abs(q.y) < 1e-6) ? a0 : atan(q.y, q.x);
  float ac = clamp(a, a0, a1);
  return length(p - (c + vec2(cos(ac), sin(ac)) * r));
}

float sdTriangle2D(vec2 p, vec2 a, vec2 b, vec2 c) {
  vec2 e0 = b - a, e1 = c - b, e2 = a - c;
  vec2 v0 = p - a, v1 = p - b, v2 = p - c;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / max(dot(e0, e0), 1e-6), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / max(dot(e1, e1), 1e-6), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / max(dot(e2, e2), 1e-6), 0.0, 1.0);
  float s = (e0.x * e2.y - e0.y * e2.x) >= 0.0 ? 1.0 : -1.0;
  float d = min(dot(pq0, pq0), min(dot(pq1, pq1), dot(pq2, pq2)));
  float m = min(s * (v0.x * e0.y - v0.y * e0.x), min(s * (v1.x * e1.y - v1.y * e1.x), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d) * (m >= 0.0 ? 1.0 : -1.0);
}

vec3 mulT3(mat3 m, vec3 v) {
  return vec3(dot(m[0], v), dot(m[1], v), dot(m[2], v));
}

float sdBox2D(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - (b - vec2(r));
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float evalDuskWaistRelief(vec3 q) {
  if (q.y < 0.08) return 1.0;
  float centerZ = mix(-0.23, 0.04, uLongAmt);
  float centerY = mix(0.44, 0.74, uLongAmt);
  float dz = q.z - centerZ, dy = q.y - centerY;
  float uLocal = dz * uWaistRot.x + dy * uWaistRot.y;
  if (abs(uLocal) > 0.34) return 1.0;
  float vLocal = -dz * uWaistRot.y + dy * uWaistRot.x;
  float u = uLocal + vLocal * mix(0.08, 0.0, uLongAmt);
  if (abs(u) > 0.22) return 1.0;
  float ax = abs(q.x);
  float s = (ax + abs(vLocal) < 1e-5) ? 0.0 : atan(ax, vLocal) * 0.48;
  if (s > 1.32) return 1.0;

  const float sMid = 0.625;
  const float a = 0.056;
  const float p = a * 1.41421356;
  const float w = 0.0245;
  const float rc = 0.0045;
  const float tCenter = 0.158;
  float t = abs(s - sMid);
  float dt = t - tCenter;
  float xi  = (-u - dt) * 0.70710678;
  float eta = (-u + dt) * 0.70710678;

  float botStemS = mix(1.22, 1.00, uLongAmt);
  float stemEnd = (s < sMid) ? (sMid - tCenter) : (botStemS - sMid - tCenter);
  float d = sdSeg2D(vec2(u, dt), vec2(0.0, 2.0 * a), vec2(0.0, stemEnd)) - w;
  d = min(d, sdBox2D(vec2(xi + p,       eta + 0.5 * w), vec2(w,           p + 0.5 * w), rc));
  d = min(d, sdBox2D(vec2(xi,           eta + p),       vec2(p + w,       w),           rc));
  d = min(d, sdBox2D(vec2(xi - p,       eta),           vec2(w,           p + w),       rc));
  d = min(d, sdBox2D(vec2(xi - 0.5 * p, eta - p),       vec2(0.5 * p + w, w),           rc));
  d = min(d, sdBox2D(vec2(xi,           eta - 0.5 * p), vec2(w,           0.5 * p + w), rc));
  return d;
}

float evalLongNianBackSpikes(vec3 q) {
  float L = uLongAmt;
  float sz0 = mix(0.56, -0.20, L);
  float sy0 = mix(0.90, 1.62, L);
  float sz1 = mix(-1.26, -0.58, L);
  float sy1 = mix(0.815, 0.42, L);
  float dz = sz1 - sz0, dy = sy1 - sy0;
  float segLen = length(vec2(dz, dy));
  float tz = dz / segLen, ty = dy / segLen;
  float nz = ty, ny = -tz;
  float rz = q.z - sz0, ry = q.y - sy0;
  float t = rz * tz + ry * ty;
  float n = rz * nz + ry * ny;

  const float numTeeth = 14.0;
  float pitch = segLen / numTeeth;
  float idx = clamp(floor(t / pitch), 0.0, numTeeth - 1.0);
  float lt = t - (idx + 0.5) * pitch;

  float taper = 1.0 - 0.36 * smoothstep(9.0, 13.5, idx);
  float hTip = 0.120 * taper;
  float hBase = -0.055;
  float halfB = pitch * 0.68;

  float alt = abs(lt);
  float dBot = hBase - n;
  float ex = halfB, ey = hBase - hTip;
  float eInv = 1.0 / max(ex * ex + ey * ey, 1e-6);
  float vx = alt, vy = n - hTip;
  float hSeg = clamp((vx * ex + vy * ey) * eInv, 0.0, 1.0);
  float distSide = length(vec2(vx - ex * hSeg, vy - ey * hSeg));
  float sideSign = (vx * ey - vy * ex) >= 0.0 ? 1.0 : -1.0;
  float d2;
  if (dBot > 0.0 && alt <= halfB) {
    d2 = dBot;
  } else if (sideSign > 0.0 && dBot <= 0.0) {
    d2 = -min(distSide, -dBot);
  } else {
    d2 = distSide;
  }

  float hFrac = clamp((n - hBase) / max(hTip - hBase, 1e-4), 0.0, 1.0);
  float wx = abs(q.x) - mix(0.044, 0.008, hFrac);
  return length(max(vec2(d2, wx), 0.0)) + min(max(d2, wx), 0.0) - 0.013;
}

float evalLongNianSash(float x, float y) {
  const float s2 = 0.70710678;
  float dy = y - 0.04;
  float xi = (x + dy) * s2;
  float eta = (x - dy) * s2;

  float dTop1 = abs(eta + 2.15) - 0.22;
  float dTop2 = abs(eta + 1.33) - 0.33;

  float dDiaTL = sdBox2D(vec2(xi - 0.02, eta + 0.45), vec2(0.70, 0.23), 0.0);
  float dDiaTR = sdBox2D(vec2(xi - 0.48, eta + 0.03), vec2(0.24, 0.65), 0.0);
  float dDiaBL = sdBox2D(vec2(xi + 0.45, eta + 0.08), vec2(0.23, 0.60), 0.0);
  float dDiaIB = sdBox2D(vec2(xi + 0.31, eta - 0.33), vec2(0.37, 0.19), 0.0);
  float dDiaIT = sdBox2D(vec2(xi + 0.10, eta - 0.24), vec2(0.16, 0.28), 0.0);
  float dDia = min(dDiaTL, min(dDiaTR, min(dDiaBL, min(dDiaIB, dDiaIT))));

  float dVert = max(sdBox2D(vec2(x - 0.77, y + 0.96), vec2(0.23, 1.24), 0.0), xi - 0.72);
  float dLowDiag = max(abs(xi + 1.32) - 0.26, -(y + 2.35));
  dLowDiag = max(dLowDiag, y + 0.36);
  float dLowHoriz = max(sdBox2D(vec2(x - 0.48, y + 2.11), vec2(0.56, 0.24), 0.0), -(xi + 1.58));
  float dMidFrame = max(min(dVert, min(dLowDiag, dLowHoriz)), (x - y - 3.12) * s2);
  dMidFrame = max(dMidFrame, -(y + 2.35));

  float dBotDiag = max(abs(xi + 2.04) - 0.21, -(y + 2.98));
  dBotDiag = max(dBotDiag, y + 1.50);
  float dBotHoriz = max(sdBox2D(vec2(x - 0.42, y + 2.77), vec2(0.62, 0.21), 0.0), -(xi + 2.25));
  float dBot = max(min(dBotDiag, dBotHoriz), -(y + 2.98));

  float d = min(dTop1, min(dTop2, min(dDia, min(dMidFrame, dBot))));
  return max(d, abs(x) - 0.98);
}

float spineOffset(float z) {
  float t = clamp(z, -1.54, 0.96);
  return uSpineBend * (0.72 * t * abs(t) - 0.38 * t - 0.08);
}

float evalBody(vec3 q) {
  vec3 head = uPHead;
#if PAOPAO_FIXED == 5
  q.x -= spineOffset(q.z);
  head.x = 0.0;
#endif
  float frontZ = (PAOPAO_FIXED == 5) ? (q.z - 0.74) : q.z;
  float frontW = smoothstep(-0.35, 0.35, frontZ) * (1.0 - uLongAmt);
  float cheekW = 1.0 + ((PAOPAO_FIXED == 3) ? 0.098 : 0.085) * smoothstep(0.60, 0.10, q.y) * frontW;
  vec3 qs = vec3(q.x / cheekW, q.y, q.z);
  float d = smin(sdEllipsoid(qs - head, uHeadRad), sdCap(qs, uBodyA[0], uBodyB[0]), 0.19);
  d = smin(d, sdCap(qs, uBodyA[1], uBodyB[1]), 0.19);
  d = smin(d, sdCap(qs, uBodyA[2], uBodyB[2]), (PAOPAO_FIXED == 5) ? 0.21 : 0.16);
  if (uLongAmt < 0.95) {
    d = mix(smax(d, 0.052 - q.y, 0.13), d, uLongAmt);
  }
  if (PAOPAO_FIXED == 0 && d < 0.06 && q.y > 0.08) {
    float dPat = evalDuskWaistRelief(q);
    if (dPat < 0.024) {
      float fadeY = smoothstep(0.08, 0.15, q.y);
      float relief = (1.0 - smoothstep(-0.004, 0.020, dPat)) * fadeY;
      d -= relief * 0.017;
    }
  }
  return d * ((PAOPAO_FIXED == 0) ? 0.86 : 0.94);
}

float evalHorns(vec3 q) {
  float dL = smin(smin(sdCap(q, uHornLA[0], uHornLB[0]), sdCap(q, uHornLA[1], uHornLB[1]), 0.042), sdCap(q, uHornLA[2], uHornLB[2]), uHornForkK);
  float dR = smin(smin(sdCap(q, uHornRA[0], uHornRB[0]), sdCap(q, uHornRA[1], uHornRB[1]), 0.042), sdCap(q, uHornRA[2], uHornRB[2]), uHornForkK);
  return min(dL, dR);
}

float evalHornGradT(vec3 q) {
#if PAOPAO_FIXED == 3
  {
    return clamp((q.y - (uHornLA[0].y + 0.02)) / max(uHornLB[1].y - uHornLA[0].y - 0.04, 0.1), 0.0, 1.0);
  }
#endif
  vec2 L1 = sdCapT(q, uHornLA[0], uHornLB[0]);
  vec2 L2 = sdCapT(q, uHornLA[1], uHornLB[1]);
  float dLMain = smin(L1.x, L2.x, 0.042);
  float tLMain = (L1.x < L2.x) ? (L1.y * 0.54) : (0.54 + L2.y * 0.46);
  vec2 LF = sdCapT(q, uHornLA[2], uHornLB[2]);
  float dL = smin(dLMain, LF.x, uHornForkK);

  vec2 R1 = sdCapT(q, uHornRA[0], uHornRB[0]);
  vec2 R2 = sdCapT(q, uHornRA[1], uHornRB[1]);
  float dRMain = smin(R1.x, R2.x, 0.042);
  float tRMain = (R1.x < R2.x) ? (R1.y * 0.54) : (0.54 + R2.y * 0.46);
  vec2 RF = sdCapT(q, uHornRA[2], uHornRB[2]);
  float dR = smin(dRMain, RF.x, uHornForkK);

  if (dL <= dR) {
    return (LF.x < dLMain - 0.015) ? ((PAOPAO_FIXED == 1) ? 0.0 : LF.y) : tLMain;
  }
  return (RF.x < dRMain - 0.015) ? ((PAOPAO_FIXED == 1) ? 0.0 : RF.y) : tRMain;
}

float evalBead(vec3 q) {
  if (PAOPAO_FIXED == 5) return 1e6;
#if PAOPAO_FIXED == 0
  {
    return sdCap(q, uKnotA, uKnotB);
  }
#elif PAOPAO_FIXED == 2
  {
    return sdEllipsoid(q - uBeadCenter, vec3(0.088, 0.082, 0.088));
  }
#elif PAOPAO_FIXED == 3
  {
    vec3 pb = mulT3(uRightBeadBasis, q - uRightBeadCenter);
    float dRing = min(sdBeadRing9(pb, 0.220, 0.068), sdTorusY(pb, 0.220, 0.012));
    float dBlue = sdEllipsoid(q - uBeadCenter, vec3(0.076, 0.076, 0.076));
    return min(dRing, dBlue);
  }
#elif PAOPAO_FIXED == 4
  {
    return sdEllipsoid(q - uBeadCenter, vec3(0.052, 0.050, 0.052));
  }
#elif PAOPAO_FIXED == 6
  {
    vec3 pb = mulT3(uRightBeadBasis, q - uRightBeadCenter);
    return min(sdBeadRing13(pb, 0.232, 0.052), sdTorusY(pb, 0.232, 0.013));
  }
#endif
  return sdBeadRing13(mulT3(uRightBeadBasis, q - uRightBeadCenter), 0.182, 0.048);
}

float evalSpikes(vec3 q) {
#if PAOPAO_FIXED == 5
  q.x -= spineOffset(q.z);
#endif
  float d = sdDorsal(q, uSpikeP01[0], uSpikeP2B[0], uSpikeMeta[0]);
  d = min(d, sdDorsal(q, uSpikeP01[1], uSpikeP2B[1], uSpikeMeta[1]));
  d = min(d, sdDorsal(q, uSpikeP01[2], uSpikeP2B[2], uSpikeMeta[2]));
  if (uNumSpikes > 3) {
    d = min(d, sdDorsal(q, uSpikeP01[3], uSpikeP2B[3], uSpikeMeta[3]));
  }
#if PAOPAO_FIXED == 5
  {
    d = min(d, evalLongNianBackSpikes(q));
  }
#endif
  return d;
}

float evalFeet(vec3 q) {
  float d = sdEllipsoid(q - uFootC[0], uFootR[0]);
  d = min(d, sdEllipsoid(q - uFootC[1], uFootR[1]));
  d = min(d, sdEllipsoid(q - uFootC[2], uFootR[2]));
  d = min(d, sdEllipsoid(q - uFootC[3], uFootR[3]));
  return d;
}

float evalTail(vec3 q) {
  vec3 pt = mulT3(uTailBasis, q - uTailAnchor);
#if PAOPAO_FIXED == 5
  {
    float dSweep = smin(smin(sdCap(pt, uTailA[0], uTailB[0]), sdCap(pt, uTailA[1], uTailB[1]), 0.045), sdCap(pt, uTailA[2], uTailB[2]), 0.030);
    return smin(dSweep, sdCap(pt, uTailA[3], uTailB[3]), 0.032);
  }
#endif
#if PAOPAO_FIXED == 6
  {
    float dSweep = smin(smin(sdCap(pt, uTailA[0], uTailB[0]), sdCap(pt, uTailA[1], uTailB[1]), 0.048), sdCap(pt, uTailA[2], uTailB[2]), 0.036);
    return smin(dSweep, sdCap(pt, uTailA[3], uTailB[3]), 0.034);
  }
#endif
  float dSweep = smin(smin(sdCap(pt, uTailA[0], uTailB[0]), sdCap(pt, uTailA[1], uTailB[1]), 0.055), sdCap(pt, uTailA[2], uTailB[2]), 0.040);
  float d = smin(sdEllipsoid(pt - vec3(0.0, 0.03, -0.13), vec3(0.175, 0.145, 0.165)), dSweep, 0.065);
  d = smin(d, sdEllipsoid(pt - vec3(0.0, -0.02, -0.26), vec3(0.135, 0.095, 0.110)), 0.055);
  d = smin(d, sdEllipsoid(vec3(abs(pt.x), pt.y, pt.z) - vec3(0.105, 0.060, -0.18), vec3(0.095, 0.105, 0.125)), 0.055);
  if (uTailA[3].w > 0.0) {
    d = smin(d, sdCap(pt, uTailA[3], uTailB[3]), 0.050);
  }
  return d;
}

float evalTailSwirl(vec3 q) {
  if (PAOPAO_FIXED == 5 || PAOPAO_FIXED == 6) return 0.0;
  vec3 pt = mulT3(uTailBasis, q - uTailAnchor);
  vec2 sc = vec2(pt.z + 0.175, pt.y - 0.075);
  float sr = length(sc);
  float sa = (abs(sc.x) + abs(sc.y) < 1e-6) ? 0.0 : atan(sc.y, sc.x);
  float spiralR = 0.028 + 0.020 * (sa + PI);
  float dSp = min(abs(sr - spiralR), abs(sr - (spiralR + 0.125)));
  float sideVis = smoothstep(0.05, 0.12, abs(pt.x));
  float swLo = (PAOPAO_FIXED == 1) ? 0.009 : 0.013;
  float swHi = (PAOPAO_FIXED == 1) ? 0.023 : 0.028;
  return (1.0 - smoothstep(swLo, swHi, dSp)) * smoothstep(0.022, 0.048, sr) * (1.0 - smoothstep(0.125, 0.155, sr)) * sideVis;
}

float evalLingGourd(vec3 q) {
  vec3 pt = mulT3(uLeftTagBasis, q - uLeftTagAnchor);
  float dUp = sdEllipsoid(pt + vec3(0.0, 0.052, 0.0), vec3(0.072, 0.065, 0.072));
  float dLo = sdEllipsoid(pt + vec3(0.0, 0.178, 0.0), vec3(0.104, 0.100, 0.104));
  return smin(dUp, dLo, 0.026);
}

float evalLingTassel(vec3 q) {
  vec3 mid = mix(uKnotA.xyz, uKnotB.xyz, 0.48) + vec3(0.0, -0.030, 0.018);
  vec4 midC = vec4(mid, 0.028);
  float dMain = smin(sdCap(q, uKnotA, midC), sdCap(q, midC, uKnotB), 0.022);
  float dSplay = sdCap(q, vec4(mid + vec3(0.012, 0.008, -0.008), 0.022), vec4(uKnotB.xyz + vec3(0.032, 0.012, -0.014), 0.022));
  return smin(dMain, dSplay, 0.018);
}

vec2 evalWangTailStrap(vec3 q) {
  vec3 pc = mulT3(uLeftCordBasis, q - uLeftCordCenter);
  float radD = abs(length(pc.xz) - 0.214) - 0.032;
  float widD = abs(pc.y) - 0.056;
  float dBand = length(max(vec2(radD, widD), 0.0)) + min(max(radD, widD), 0.0) - 0.009;
  vec3 bp = vec3(pc.x - 0.252, pc.y, pc.z + 0.012);
  float bq1 = length(vec2(bp.y * 1.12, bp.z * 0.88)) - 0.050;
  float bq2 = length(vec2((bp.y + 0.018) * 1.15, (bp.z - 0.016) * 0.92)) - 0.036;
  float dBuckle = min(length(vec2(bq1, bp.x)) - 0.016, length(vec2(bq2, bp.x - 0.006)) - 0.013);
  return vec2(dBand, dBuckle);
}

vec2 evalWangTasselParts(vec3 q) {
  vec3 pt = mulT3(uLeftTagBasis, q - uLeftTagAnchor);
  float dKnot = sdRoundBox(pt - vec3(0.004, -0.030, 0.0), vec3(0.024, 0.038, 0.062), 0.014);
  float d1 = sdCap(pt, vec4( 0.005, -0.040, -0.028, 0.021), vec4( 0.011, -0.405, -0.084, 0.017));
  float d2 = sdCap(pt, vec4(-0.004, -0.040, -0.010, 0.022), vec4(-0.006, -0.440, -0.028, 0.018));
  float d3 = sdCap(pt, vec4( 0.005, -0.040,  0.010, 0.022), vec4( 0.008, -0.435,  0.030, 0.018));
  float d4 = sdCap(pt, vec4(-0.004, -0.040,  0.028, 0.021), vec4(-0.004, -0.392,  0.082, 0.017));
  float dStrands = min(min(d1, d2), min(d3, d4));
  return vec2(dKnot, dStrands);
}

float evalCord(vec3 q) {
  if (PAOPAO_FIXED == 5) return 1e6;
#if PAOPAO_FIXED == 6
  {
    vec2 wb = evalWangTailStrap(q);
    return min(wb.x, wb.y);
  }
#endif
#if PAOPAO_FIXED == 4
  {
    float dLoop = sdTorusY(mulT3(uLeftCordBasis, q - uLeftCordCenter), 0.197, 0.028);
    float dLink = sdCap(q, uLinkCordA, uLinkCordB);
    vec3 pt = mulT3(uLeftTagBasis, q - uLeftTagAnchor);
    float dWaist = sdTorusY(pt + vec3(0.0, 0.102, 0.0), 0.068, 0.019);
    float dCork = sdEllipsoid(pt - vec3(0.0, 0.020, 0.0), vec3(0.024, 0.030, 0.024));
    float dStub = sdEllipsoid(pt + vec3(0.0, 0.272, 0.0), vec3(0.015, 0.026, 0.015));
    return min(min(dLoop, dLink), min(dWaist, min(dCork, dStub)));
  }
#endif
  if (PAOPAO_FIXED == 3) return min(sdCap(q, uKnotA, uKnotB), sdCap(q, uLinkCordA, uLinkCordB));
  if (PAOPAO_FIXED == 2) return sdCap(q, uLinkCordA, uLinkCordB);
#if PAOPAO_FIXED == 0
  {
    float dLoop = sdTorusY(mulT3(uLeftCordBasis, q - uLeftCordCenter), 0.182, 0.025);
    return min(dLoop, sdCap(q, uLinkCordA, uLinkCordB));
  }
#endif
  return min(sdTorusY(mulT3(uLeftCordBasis, q - uLeftCordCenter), 0.162, 0.022), sdCap(q, uLinkCordA, uLinkCordB));
}

float evalTag(vec3 q) {
  if (PAOPAO_FIXED == 5) return 1e6;
  if (PAOPAO_FIXED == 4) return min(evalLingGourd(q), evalLingTassel(q));
#if PAOPAO_FIXED == 6
  {
    vec2 wt = evalWangTasselParts(q);
    return smin(wt.x, wt.y, 0.012);
  }
#endif
  vec3 pt = mulT3(uLeftTagBasis, q - uLeftTagAnchor);
  float halfY = (PAOPAO_FIXED == 0) ? 0.205 : ((PAOPAO_FIXED == 2) ? 0.188 : ((PAOPAO_FIXED == 3) ? 0.185 : 0.228));
  float halfZ = (PAOPAO_FIXED == 0) ? 0.072 : ((PAOPAO_FIXED == 2) ? 0.066 : ((PAOPAO_FIXED == 3) ? 0.068 : 0.070));
  pt.y += halfY + 0.004;
  return sdRoundBox(pt, vec3(0.014, halfY, halfZ), 0.005);
}

float evalTagEdge(vec3 q) {
  if (PAOPAO_FIXED == 4) return (evalLingTassel(q) < evalLingGourd(q)) ? 1.0 : 0.0;
#if PAOPAO_FIXED == 6
  {
    vec2 wt = evalWangTasselParts(q);
    return (wt.x < wt.y) ? 1.0 : 0.0;
  }
#endif
  vec3 pt = mulT3(uLeftTagBasis, q - uLeftTagAnchor);
  float halfY = (PAOPAO_FIXED == 0) ? 0.205 : ((PAOPAO_FIXED == 2) ? 0.188 : ((PAOPAO_FIXED == 3) ? 0.185 : 0.228));
  float halfZ = (PAOPAO_FIXED == 0) ? 0.072 : ((PAOPAO_FIXED == 2) ? 0.066 : ((PAOPAO_FIXED == 3) ? 0.068 : 0.070));
  pt.y += halfY + 0.004;
  return min((halfY + 0.005) - abs(pt.y), (halfZ + 0.005) - abs(pt.z));
}

float evalPartById(int part, vec3 q) {
  float d = 1e6;
  if (part == 0) d = evalBody(q);
  else if (part == 1) d = evalHorns(q);
  else if (part == 2) d = evalBead(q);
  else if (part == 3) d = evalSpikes(q);
  else if (part == 4) d = evalFeet(q);
  else if (part == 5) d = evalTail(q);
  else d = min(evalCord(q), evalTag(q));
  return d * uScaleInv.z;
}

float evalScene(vec3 q) {
  float d = evalBody(q);
  d = min(d, evalHorns(q));
  d = min(d, evalBead(q));
  d = min(d, evalSpikes(q));
  d = min(d, evalFeet(q));
  d = min(d, evalTail(q));
  d = min(d, min(evalCord(q), evalTag(q)));
  return d * uScaleInv.z;
}

vec3 calcNormal(vec3 p, int part, float d0) {
  const float e = 0.0035;
  vec3 q = vec3(p.x * uScaleInv.x, p.y * uScaleInv.y, p.z * uScaleInv.x);
  float dx = evalPartById(part, q + vec3(e * uScaleInv.x, 0.0, 0.0)) - d0;
  float dy = evalPartById(part, q + vec3(0.0, e * uScaleInv.y, 0.0)) - d0;
  float dz = evalPartById(part, q + vec3(0.0, 0.0, e * uScaleInv.x)) - d0;
  vec3 n = vec3(dx, dy, dz);
  float l = length(n);
  return l > 1e-6 ? n / l : vec3(0.0, 1.0, 0.0);
}

vec4 evalBodyAlbedo(vec3 pLocal, vec3 nLocal, float aaWorld, out float accentMask) {
  vec3 q = vec3(pLocal.x * uScaleInv.x, pLocal.y * uScaleInv.y, pLocal.z * uScaleInv.x);
  vec3 col = uBodyBase;
  float inkMask = 0.0;
  accentMask = 0.0;

  vec3 qh = q - uPHead;
  if (qh.z > 0.14 && nLocal.z > 0.20) {
    float fx = qh.x / uHeadRad.x;
    float fy = qh.y / uHeadRad.y;
    vec2 lk = clamp(uLook, vec2(-0.06, -0.045), vec2(0.06, 0.045));
    if (uExpr == 4) {
      fy *= mix(1.0, 1.0 / max(uScaleInv.y, 0.65), 0.95) * 0.90;
    }
    float aa = max(0.015, aaWorld * 2.1);
    float faceFade = smoothstep(0.20, 0.36, nLocal.z);

    if (PAOPAO_FIXED == 3) {
      vec3 siBlush = vec3(0.910, 0.549, 0.518);
      float sideX = (fx >= 0.0) ? 0.625 : -0.625;
      vec2 sp = vec2(fx - sideX, fy + 0.315);
      float dS1 = sdSeg2D(sp, vec2(-0.068, -0.044), vec2(-0.014, 0.040)) - 0.023;
      float dS2 = sdSeg2D(sp, vec2( 0.016, -0.052), vec2( 0.070, 0.032)) - 0.023;
      float slashA = (1.0 - smoothstep(-aa, aa, min(dS1, dS2))) * mix(0.88, 1.0, clamp(uBlush, 0.0, 1.0)) * faceFade;
      if (uBlush > 0.01) {
        vec2 bq = vec2((abs(fx) - 0.64) / 0.18, (fy + 0.33) / 0.10);
        float ba = (1.0 - smoothstep(0.40, 1.05, length(bq))) * uBlush * 0.42 * faceFade;
        col = mix(col, siBlush, ba);
      }
      col = mix(col, siBlush, slashA);
      accentMask = max(accentMask, slashA);
    } else if (uBlush > 0.01) {
      vec2 bq = vec2((abs(fx) - 0.60) / 0.17, (fy + 0.28) / 0.095);
      float ba = (1.0 - smoothstep(0.42, 1.05, length(bq))) * uBlush * 0.54 * faceFade;
      vec3 blushCol = (PAOPAO_FIXED == 0) ? vec3(0.91, 0.49, 0.52) : vec3(0.96, 0.66, 0.66);
      col = mix(col, blushCol, ba);
    }

    bool isNianLike = (PAOPAO_FIXED == 2 || PAOPAO_FIXED == 5);
    {
      float browY = isNianLike ? 0.43 : ((PAOPAO_FIXED == 0) ? 0.40 : 0.39);
      if (uExpr == 2) browY = isNianLike ? 0.45 : 0.43;
      if (uExpr == 4) browY = 0.46;
      if (uExpr == 3) browY = 0.35;
      if (uExpr == 5) browY = 0.29;
      else if (uExpr == 0) browY = mix(0.29, browY, uEyeOpen);

      float bx = abs(fx - lk.x * 0.32) - (PAOPAO_FIXED == 3 ? 0.28 : (PAOPAO_FIXED == 6 ? 0.31 : (PAOPAO_FIXED == 0 ? 0.38 : 0.36)));
      float by = fy - lk.y * 0.32 - browY;
      if (isNianLike && uExpr != 5 && uExpr != 4 && uExpr != 2) {
        float rx = bx * 0.956 + by * 0.292;
        float ry = -bx * 0.292 + by * 0.956;
        bx = rx; by = ry;
      }
      float rxR = PAOPAO_FIXED == 3 ? 0.098 : (PAOPAO_FIXED == 6 ? 0.098 : (PAOPAO_FIXED == 0 ? 0.105 : (PAOPAO_FIXED == 4 ? 0.112 : 0.122)));
      float ryR = PAOPAO_FIXED == 3 ? 0.084 : (PAOPAO_FIXED == 6 ? 0.072 : (PAOPAO_FIXED == 0 ? 0.085 : 0.078));
      vec2 bp = vec2(bx / rxR, by / ryR);
      float dBrow = (length(bp) - 1.0) * 0.092;
      float fillA = (1.0 - smoothstep(-aa, aa, dBrow)) * faceFade;
      float rimA = PAOPAO_FIXED == 3 ? 0.0 : (1.0 - smoothstep(0.0, aa + 0.015, abs(dBrow))) * faceFade;
      col = mix(col, uBrowFill, fillA);
      if (PAOPAO_FIXED == 3) inkMask = max(inkMask, fillA);
      col = mix(col, uBrowEdge, rimA * 0.85);
      accentMask = max(accentMask, max(fillA, rimA * 0.85));
    }

    float ax = abs(fx);
    float fxL = fx - lk.x;
    float ex = abs(fxL) - ((PAOPAO_FIXED == 3) ? 0.43 : ((PAOPAO_FIXED == 6) ? 0.42 : 0.45));
    float ey = fy - lk.y;

    if (uExpr == 0) {
      float open01 = clamp(uEyeOpen, 0.0, 1.0);
      if (PAOPAO_FIXED == 4 && fxL < 0.0) {
        float exW = fxL + 0.45;
        float dWink = sdSeg2D(vec2(exW, ey), vec2(-0.172, -0.112), vec2(0.172, -0.068)) - 0.036;
        float wa = (1.0 - smoothstep(-aa, aa, dWink)) * faceFade;
        col = mix(col, uInkCol, wa);
        inkMask = max(inkMask, wa);
      } else {
        float halfW = isNianLike ? 0.186 : ((PAOPAO_FIXED == 3) ? 0.202 : ((PAOPAO_FIXED == 4) ? 0.200 : ((PAOPAO_FIXED == 6) ? 0.198 : 0.196)));
        float botCapCenterY = isNianLike ? -0.190 : ((PAOPAO_FIXED == 6) ? -0.212 : ((PAOPAO_FIXED == 0) ? -0.186 : ((PAOPAO_FIXED == 4) ? -0.182 : -0.172)));
        float topOpenY = isNianLike ? 0.182 : ((PAOPAO_FIXED == 3) ? 0.156 : ((PAOPAO_FIXED == 6) ? 0.160 : ((PAOPAO_FIXED == 0) ? 0.148 : ((PAOPAO_FIXED == 4) ? 0.145 : 0.135))));
        float curTopY = mix(-0.235, topOpenY, open01);
        float lidSlope = isNianLike ? (0.37 * open01) : ((PAOPAO_FIXED == 3) ? (0.21 * open01) : ((PAOPAO_FIXED == 4) ? (-0.11 * open01) : 0.0));

        if (open01 > 0.08) {
          float capTopPad = isNianLike ? 0.12 : ((PAOPAO_FIXED == 3) ? 0.08 : 0.05);
          float dCap = sdSeg2D(vec2(ex, ey), vec2(0.0, topOpenY + capTopPad), vec2(0.0, botCapCenterY)) - halfW;
          float dClip = (ey - (curTopY + lidSlope * ex)) / sqrt(1.0 + lidSlope * lidSlope);
          float dEyeShape = max(dCap, dClip);
          float eyeFillA = (1.0 - smoothstep(-aa, aa, dEyeShape)) * faceFade;
          float gT = clamp((ey - (botCapCenterY - halfW)) / max(topOpenY - (botCapCenterY - halfW), 0.1), 0.0, 1.0);
          bool wangWhiteEye = (PAOPAO_FIXED == 6 && fxL < 0.0);
          vec3 eyeCol = wangWhiteEye
            ? ((uUseCustomEye > 0.5) ? mix(uEyeColTop, vec3(0.96, 0.95, 0.92), 0.75) : mix(vec3(0.918, 0.898, 0.855), vec3(0.957, 0.941, 0.910), gT))
            : mix(uEyeColBot, uEyeColTop, gT);
          col = mix(col, eyeCol, eyeFillA);
          accentMask = max(accentMask, eyeFillA);

#if PAOPAO_FIXED == 3
          {
            float dHi = length(vec2(ex + 0.055, ey - (curTopY - 0.115))) - 0.042;
            float dGlint = (abs(ex - 0.058) + abs(ey - (botCapCenterY - 0.035))) * 0.707 - 0.028;
            float hiA = (1.0 - smoothstep(-aa * 0.7, aa * 0.7, dHi)) * eyeFillA * 0.48;
            float glA = (1.0 - smoothstep(-aa * 0.7, aa * 0.7, dGlint)) * eyeFillA * 0.28;
            col = mix(col, vec3(0.96, 0.995, 1.0), max(hiA, glA));
          }
#else
          {
            float dOut = abs(dEyeShape) - ((PAOPAO_FIXED == 6) ? 0.024 : ((PAOPAO_FIXED == 0 || PAOPAO_FIXED == 4) ? 0.021 : 0.019));
            float outA = (1.0 - smoothstep(-aa, aa, dOut)) * faceFade;
            if (wangWhiteEye) {
              col = mix(col, vec3(0.639, 0.522, 0.267), outA);
              accentMask = max(accentMask, outA);
            } else {
              col = mix(col, uInkCol, outA);
              inkMask = max(inkMask, outA);
            }
          }
#endif
        }

        float archAmt = isNianLike ? mix(0.015, -0.008, open01)
          : ((PAOPAO_FIXED == 3) ? mix(0.032, -0.008, open01)
          : ((PAOPAO_FIXED == 0 || PAOPAO_FIXED == 4 || PAOPAO_FIXED == 6) ? mix(0.040, -0.010, open01) : mix(0.055, -0.028, open01)));
        float arch = archAmt * (ex * ex) / (halfW * halfW);
        float lidInW = halfW + (isNianLike ? 0.030 : ((PAOPAO_FIXED == 3) ? 0.038 : mix(0.030, (PAOPAO_FIXED == 0 || PAOPAO_FIXED == 4 || PAOPAO_FIXED == 6) ? 0.064 : 0.055, open01)));
        float lidOutW = halfW + (isNianLike ? mix(0.035, 0.074, open01) : ((PAOPAO_FIXED == 3) ? mix(0.032, 0.058, open01) : mix(0.030, (PAOPAO_FIXED == 0 || PAOPAO_FIXED == 4 || PAOPAO_FIXED == 6) ? 0.070 : 0.055, open01)));
        float lidThick = mix(0.032, (PAOPAO_FIXED == 0 || PAOPAO_FIXED == 3 || PAOPAO_FIXED == 4 || PAOPAO_FIXED == 6) ? 0.047 : 0.043, open01);
        float dLid = sdSeg2D(vec2(ex, ey - arch), vec2(-lidInW, curTopY + 0.008 - lidSlope * lidInW), vec2(lidOutW, curTopY + 0.008 + lidSlope * lidOutW)) - lidThick;
        float lidA = (1.0 - smoothstep(-aa, aa, dLid)) * faceFade;
        col = mix(col, uInkCol, lidA);
        inkMask = max(inkMask, lidA);
      }
    } else if (uExpr == 1) {
      float curve = 0.050 * (ex * ex) / (0.21 * 0.21);
      float dBar = sdSeg2D(vec2(ex, ey - curve), vec2(-0.23, -0.22), vec2(0.23, -0.22)) - 0.032;
      float ba = (1.0 - smoothstep(-aa, aa, dBar)) * faceFade;
      col = mix(col, uInkCol, ba);
      inkMask = max(inkMask, ba);
    } else if (uExpr == 2) {
      float dArc = sdArc2D(vec2(ex, ey), vec2(0.0, -0.27), 0.27, 0.30 * PI, 0.70 * PI) - 0.036;
      float aa2 = (1.0 - smoothstep(-aa, aa, dArc)) * faceFade;
      col = mix(col, uInkCol, aa2);
      inkMask = max(inkMask, aa2);
    } else if (uExpr == 3) {
      float dTop = sdSeg2D(vec2(ex, ey), vec2(-0.145, -0.07), vec2(0.145, 0.08)) - 0.030;
      float dBot = sdSeg2D(vec2(ex, ey), vec2(-0.145, -0.07), vec2(0.145, -0.22)) - 0.030;
      float pa = (1.0 - smoothstep(-aa, aa, min(dTop, dBot))) * faceFade;
      col = mix(col, uInkCol, pa);
      inkMask = max(inkMask, pa);
    } else if (uExpr == 4) {
      float eyeOff = (PAOPAO_FIXED == 3) ? 0.43 : 0.45;
      float sSign = (fx >= 0.0) ? 1.0 : -1.0;
      vec2 sp = vec2(fx - sSign * eyeOff, fy + 0.075);
      float sr = length(sp);
      float fillA = (1.0 - smoothstep(-aa, aa, sr - 0.212)) * faceFade * ((PAOPAO_FIXED == 0) ? 0.92 : 0.72);
      col = mix(col, vec3(0.99, 0.99, 0.98), fillA);
      accentMask = max(accentMask, fillA);
      float ang = ((abs(sp.x) + abs(sp.y) < 1e-6) ? 0.0 : atan(sp.y, sp.x)) * sSign + uFxExtra.x * 7.2;
      float pitchR = 0.074;
      float turns = sr / pitchR - ang / TAU;
      float dTurn = abs(fract(turns) - 0.5) * pitchR;
      float dSp = min(max(dTurn - 0.019, sr - 0.194), sr - 0.022);
      float spA = (1.0 - smoothstep(-aa, aa, dSp)) * faceFade;
      col = mix(col, uInkCol, spA);
      inkMask = max(inkMask, spA);
    } else if (uExpr == 5) {
      float dArc = isNianLike
        ? (sdArc2D(vec2(ex, ey), vec2(0.0, -0.04), 0.205, -0.80 * PI, -0.20 * PI) - 0.034)
        : (sdArc2D(vec2(ex, ey), vec2(0.0, -0.02), 0.24, -0.70 * PI, -0.30 * PI) - 0.032);
      float sa = (1.0 - smoothstep(-aa, aa, dArc)) * faceFade;
      col = mix(col, uInkCol, sa);
      inkMask = max(inkMask, sa);
    }

    vec3 tongueCol = vec3(0.918, 0.565, 0.506);
    if (uExpr == 2) {
      float dTongue = length(vec2(fx / 0.150, (fy + 0.39) / 0.165)) - 1.0;
      float belowLip = 1.0 - smoothstep(-0.30 - aa, -0.30 + aa, fy);
      float ta = (1.0 - smoothstep(-aa, aa, dTongue * 0.14)) * belowLip * faceFade;
      col = mix(col, tongueCol, ta);
      accentMask = max(accentMask, ta);
      float ma = (1.0 - smoothstep(-aa, aa, abs(dTongue * 0.14) - 0.022)) * belowLip * faceFade;
      col = mix(col, uInkCol, ma);
      inkMask = max(inkMask, ma);
      float dW = sdArc2D(vec2(ax, fy), vec2(0.100, -0.255), 0.100, -0.92 * PI, -0.08 * PI) - 0.025;
      float wa = (1.0 - smoothstep(-aa, aa, dW)) * faceFade;
      col = mix(col, uInkCol, wa);
      inkMask = max(inkMask, wa);
      if (isNianLike || PAOPAO_FIXED == 3) {
        float dFang = sdTriangle2D(vec2(fx, fy), vec2(0.052, -0.338), vec2(0.126, -0.332), vec2(0.090, -0.440));
        float fa = (1.0 - smoothstep(-aa, aa, dFang)) * faceFade;
        col = mix(col, vec3(1.0), fa);
        accentMask = max(accentMask, fa);
        float fo = (1.0 - smoothstep(-aa, aa, abs(dFang) - 0.014)) * faceFade * 0.90;
        col = mix(col, uInkCol, fo);
        inkMask = max(inkMask, fo);
      }
    } else if (uExpr == 4) {
      float mx = clamp(fx, -0.155, 0.155);
      float mPhase = uFxExtra.x * 4.5;
      float my = -0.350 + 0.026 * sin(mx * 23.0 + mPhase);
      float slope = 0.026 * 23.0 * cos(mx * 23.0 + mPhase);
      float dWave = length(vec2(fx - mx, (fy - my) / sqrt(1.0 + slope * slope * 0.4225))) - 0.022;
      float wa = (1.0 - smoothstep(-aa, aa, dWave)) * faceFade;
      col = mix(col, uInkCol, wa);
      inkMask = max(inkMask, wa);
    } else if (PAOPAO_FIXED == 0) {
      float dPout = sdArc2D(vec2(fx, fy), vec2(0.0, -0.445), 0.098, 0.18 * PI, 0.82 * PI) - 0.024;
      float pa = (1.0 - smoothstep(-aa, aa, dPout)) * faceFade;
      col = mix(col, uInkCol, pa);
      inkMask = max(inkMask, pa);
    } else if (PAOPAO_FIXED == 6) {
      float dFrown = sdSeg2D(vec2(ax, fy), vec2(0.0, -0.312), vec2(0.078, -0.366)) - 0.021;
      float fa = (1.0 - smoothstep(-aa, aa, dFrown)) * faceFade;
      col = mix(col, uInkCol, fa);
      inkMask = max(inkMask, fa);
    } else {
      if (PAOPAO_FIXED == 4 && uExpr != 5) {
        vec2 bp0 = vec2(fx + 0.155, fy + 0.285);
        vec2 br = vec2(bp0.x * 0.900 - bp0.y * 0.436, bp0.x * 0.436 + bp0.y * 0.900);
        float dBlep = (length(vec2(br.x / 0.066, br.y / 0.052)) - 1.0) * 0.054;
        float ba = (1.0 - smoothstep(-aa, aa, dBlep)) * faceFade;
        float bo = (1.0 - smoothstep(-aa, aa, abs(dBlep) - 0.018)) * faceFade;
        col = mix(col, vec3(0.957, 0.549, 0.490), ba);
        accentMask = max(accentMask, ba);
        col = mix(col, uInkCol, bo);
        inkMask = max(inkMask, bo);
      }
      float dW = sdArc2D(vec2(ax, fy), vec2(0.088, -0.292), 0.088, -0.92 * PI, -0.10 * PI) - 0.022;
      float wa = (1.0 - smoothstep(-aa, aa, dW)) * faceFade;
      col = mix(col, uInkCol, wa);
      inkMask = max(inkMask, wa);
      if (isNianLike && uExpr == 5) {
        float dLine = sdSeg2D(vec2(fx, fy), vec2(0.125, -0.355), vec2(0.145, -0.468)) - 0.024;
        float dDrop = length(vec2((fx - 0.148) / 0.056, (fy + 0.492) / 0.064)) - 1.0;
        float dDrool = min(dLine, dDrop * 0.056);
        float dFill = (1.0 - smoothstep(-aa, aa, dDrool)) * faceFade;
        float dRim = (1.0 - smoothstep(-aa, aa, abs(dDrool) - 0.018)) * faceFade;
        float dSpec = (1.0 - smoothstep(-aa, aa, length(vec2(fx - 0.132, fy + 0.478)) - 0.018)) * faceFade;
        col = mix(col, vec3(0.596, 0.863, 0.941), dFill * 0.95);
        col = mix(col, vec3(1.0), dSpec * 0.78);
        col = mix(col, uInkCol, dRim * 0.90);
        accentMask = max(accentMask, dFill);
        inkMask = max(inkMask, dRim * 0.90);
      }
    }
  }

#if PAOPAO_FIXED == 0
  {
    float dPat = evalDuskWaistRelief(q);
    if (dPat < 0.026) {
      float aa = max(0.006, aaWorld * 1.35);
      float fadeY = smoothstep(0.08, 0.15, q.y);
      float baseShadow = (1.0 - smoothstep(0.001, 0.022, dPat)) * smoothstep(-0.005, 0.003, dPat) * fadeY;
      col = mix(col, vec3(0.13, 0.15, 0.18), baseShadow * 0.62);
      float strokeA = (1.0 - smoothstep(-aa, aa, dPat - 0.002)) * fadeY;
      if (strokeA > 0.005) {
        float topFlat = 1.0 - smoothstep(-0.015, -0.002, dPat);
        vec3 ridgeCol = mix(vec3(0.878, 0.776, 0.596), vec3(0.98, 0.91, 0.75), topFlat * 0.34);
        col = mix(col, ridgeCol, strokeA * 0.98);
        accentMask = max(accentMask, strokeA * 0.98);
      }
    }
  }
#elif PAOPAO_FIXED == 2
  {
    float centerZ = mix(-0.26, 0.03, uLongAmt);
    float centerY = mix(0.44, 0.62, uLongAmt);
    float dz = q.z - centerZ, dy = q.y - centerY;
    float uLocal = dz * uWaistRot.x + dy * uWaistRot.y;
    float vLocal = -dz * uWaistRot.y + dy * uWaistRot.x;
    if (q.y > 0.07 && uLocal < 0.36) {
      float u = uLocal - vLocal * mix(0.20, 0.0, uLongAmt);
      float v = vLocal;
      if (abs(u) < 0.175 && abs(v) < 0.98) {
        float aa = max(0.008, aaWorld * 1.40);
        float dSash = max(abs(u) - 0.145, abs(v) - 0.95);
        float sashA = 1.0 - smoothstep(-aa, aa, dSash);
        if (sashA > 0.005) {
          float flankVis = smoothstep(0.28, 0.48, abs(nLocal.x));
          float whiteCutA = 0.0;
          if (flankVis > 0.005 && abs(v) < 0.22) {
            vec2 p = vec2(u, v);
            float dCut = min(
              min(sdSeg2D(p, vec2(-0.092, -0.132), vec2(-0.092, 0.132)),
                  sdSeg2D(p, vec2(-0.092,  0.132), vec2( 0.092, 0.132))),
              min(sdSeg2D(p, vec2( 0.092,  0.132), vec2( 0.092, -0.132)),
                  sdSeg2D(p, vec2( 0.092, -0.132), vec2(-0.030, -0.132)))
            );
            dCut = min(dCut, min(
              sdSeg2D(p, vec2(-0.030, -0.132), vec2(-0.030, 0.052)),
              min(sdSeg2D(p, vec2(-0.030, 0.052), vec2(0.036, 0.052)),
                  sdSeg2D(p, vec2(0.036, 0.052), vec2(0.036, -0.042)))
            )) - 0.022;
            whiteCutA = (1.0 - smoothstep(-aa, aa, dCut)) * flankVis;
          }
          vec3 sashBase = (uUseCustomAccent > 0.5) ? uAccentBase : vec3(0.792, 0.165, 0.137);
          col = mix(col, mix(sashBase, uBodyBase, whiteCutA), sashA);
          accentMask = max(accentMask, sashA);
        }
      }
    }
  }
#elif PAOPAO_FIXED == 5
  {
    float centerZ = mix(0.46, 0.14, uLongAmt);
    float centerY = mix(0.47, 1.50, uLongAmt);
    float dz = q.z - centerZ, dy = q.y - centerY;
    float uLocal = dz * uWaistRot.x + dy * uWaistRot.y;
    float vLocal = -dz * uWaistRot.y + dy * uWaistRot.x;
    if (abs(uLocal) < 0.21) {
      const float halfW = 0.142;
      float x = -uLocal / halfW;
      float ax = abs(q.x - spineOffset(q.z));
      float s = (ax + abs(vLocal) < 1e-5) ? 0.0 : atan(ax, vLocal) * 0.37;
      float y = (0.55 - s) / halfW;
      float dSash = evalLongNianSash(x, y) * halfW;
      float aa = max(0.007, aaWorld * 1.35);
      float sashA = 1.0 - smoothstep(-aa, aa, dSash);
      if (sashA > 0.005) {
        vec3 sashBase = (uUseCustomAccent > 0.5) ? uAccentBase : vec3(0.855, 0.129, 0.208);
        col = mix(col, sashBase, sashA);
        accentMask = max(accentMask, sashA);
      }
    }
  }
#elif PAOPAO_FIXED == 3
  {
    if (abs(nLocal.x) > 0.42) {
      float centerZ = mix(-0.19, 0.02, uLongAmt);
      float centerY = mix(0.44, 0.62, uLongAmt);
      float dz = q.z - centerZ, dy = q.y - centerY;
      float u = dz * uWaistRot.x + dy * uWaistRot.y;
      float v = -dz * uWaistRot.y + dy * uWaistRot.x;
      if (abs(u) < 0.16 && abs(v) < 0.26) {
        float sideFade = smoothstep(0.42, 0.60, abs(nLocal.x));
        float aa = max(0.008, aaWorld * 1.35);
        float dDia1 = (abs(u) + abs(v)) * 0.707 - 0.068;
        float dDia2 = (abs(u) + abs(abs(v) - 0.125)) * 0.707 - 0.042;
        float dAll = min(dDia1, dDia2);
        vec3 fillCol = (uUseCustomAccent > 0.5) ? uAccentBase : vec3(0.737, 0.878, 0.659);
        vec3 edgeCol = (uUseCustomAccent > 0.5) ? uAccentShad : vec3(0.494, 0.659, 0.416);
        float fA = (1.0 - smoothstep(-aa, aa, dAll)) * sideFade * 0.78;
        float eA = (1.0 - smoothstep(-aa, aa, abs(dAll) - 0.008)) * sideFade * 0.55;
        col = mix(col, fillCol, fA);
        col = mix(col, edgeCol, eA);
        accentMask = max(accentMask, max(fA, eA));
      }
    }
  }
#elif PAOPAO_FIXED == 1
  if (abs(nLocal.x) > 0.34) {
    float centerZ = mix(-0.15, 0.04, uLongAmt);
    float centerY = mix(0.46, 0.66, uLongAmt);
    float dz = q.z - centerZ, dy = q.y - centerY;
    float u = dz * uWaistRot.x + dy * uWaistRot.y;
    float v = -dz * uWaistRot.y + dy * uWaistRot.x;
    const float cell = 0.128;
    const float halfGrid = cell * 1.5;
    if (abs(u) < halfGrid + 0.025 && abs(v) < halfGrid + 0.025) {
      float sideFade = smoothstep(0.34, 0.54, abs(nLocal.x));
      float aa = max(0.008, aaWorld * 1.35);
      float hb = cell * 0.485 - 0.009;
      float minD = 1e6;
      for (int i = 0; i < 5; i++) {
        vec2 off = (i == 0) ? vec2(-1.0, -1.0) : (i == 1) ? vec2(1.0, -1.0) : (i == 2) ? vec2(0.0, 0.0) : (i == 3) ? vec2(-1.0, 1.0) : vec2(1.0, 1.0);
        vec2 d2 = abs(vec2(u, v) - off * cell) - vec2(hb);
        float dBox = length(max(d2, 0.0)) + min(max(d2.x, d2.y), 0.0) - 0.009;
        minD = min(minD, dBox);
      }
      col = mix(col, vec3(0.588, 0.620, 0.651), (1.0 - smoothstep(-aa, aa, minD)) * sideFade);
      col = mix(col, vec3(0.420, 0.451, 0.486), (1.0 - smoothstep(-aa, aa, abs(minD) - 0.009)) * sideFade * 0.85);
    }
  }
#elif PAOPAO_FIXED == 6
  if (abs(nLocal.x) > 0.42) {
    float centerZ = mix(-0.15, 0.04, uLongAmt);
    float centerY = mix(0.44, 0.64, uLongAmt);
    float dz = q.z - centerZ, dy = q.y - centerY;
    float u = dz * uWaistRot.x + dy * uWaistRot.y;
    float v = -dz * uWaistRot.y + dy * uWaistRot.x;
    if (abs(u) < 0.27 && abs(v) < 0.27) {
      float sideFade = smoothstep(0.42, 0.62, abs(nLocal.x));
      float aa = max(0.007, aaWorld * 1.35);
      float dH = sdSeg2D(vec2(u, v), vec2(-0.215, 0.0), vec2(0.215, 0.0)) - 0.017;
      float dV = sdSeg2D(vec2(u, v), vec2(0.0, -0.220), vec2(0.0, 0.220)) - 0.017;
      float dHub = (abs(u) + abs(v)) * 0.7071 - 0.068;
      float dStar = smin(min(dH, dV), dHub, 0.018);
      float dAll = max(dStar, 0.032 - length(vec2(u, v)));
      vec3 fillCol = (uUseCustomAccent > 0.5) ? uAccentBase : vec3(0.659, 0.486, 0.251);
      vec3 edgeCol = (uUseCustomAccent > 0.5) ? uAccentShad : vec3(0.455, 0.322, 0.141);
      float fA = (1.0 - smoothstep(-aa, aa, dAll)) * sideFade * 0.94;
      float eA = (1.0 - smoothstep(-aa, aa, abs(dAll) - 0.007)) * sideFade * 0.72;
      col = mix(col, fillCol, fA);
      col = mix(col, edgeCol, eA);
      accentMask = max(accentMask, max(fA, eA));
    }
  }
#endif

  return vec4(col, inkMask);
}

vec3 shadeHit(vec3 pLocal, vec3 nLocal, vec3 nCam, vec3 rdCam, vec3 rdLocal, int mat, int otherMat, float seamDist, float otherDist, float ao, float aux, float aaWorld) {
  vec3 base = uBodyBase, lit = uBodyLit, shad = uBodyShad;
  bool isGlossyBead = false;
  float keepUnshaded = 0.0;

  if (mat == 1) {
    float accM = 0.0;
    vec4 al = evalBodyAlbedo(pLocal, nLocal, aaWorld, accM);

    if (nLocal.z > 0.18 || abs(nLocal.x) > 0.22) {
      float eps = aaWorld * 0.28;
      vec3 axX = uCamToLocal[0] * eps;
      vec3 axY = uCamToLocal[1] * eps;
      float m1, m2, m3, m4;
      vec4 s1 = evalBodyAlbedo(pLocal - axX - axY, nLocal, aaWorld * 0.7, m1);
      vec4 s2 = evalBodyAlbedo(pLocal + axX - axY, nLocal, aaWorld * 0.7, m2);
      vec4 s3 = evalBodyAlbedo(pLocal - axX + axY, nLocal, aaWorld * 0.7, m3);
      vec4 s4 = evalBodyAlbedo(pLocal + axX + axY, nLocal, aaWorld * 0.7, m4);
      al = (al + s1 + s2 + s3 + s4) * 0.2;
      accM = (accM + m1 + m2 + m3 + m4) * 0.2;
    }
    base = al.rgb;
    keepUnshaded = al.a;
    if (keepUnshaded > 0.96) return base;
#if PAOPAO_FIXED == 0
    {
      float warmC = clamp((base.r - base.b) * 2.2, 0.0, 1.0);
      vec3 baseLit = mix(base, vec3(1.0), 0.25);
      vec3 baseShad = base * vec3(0.72, 0.74, 0.78);
      lit = (accM > 0.2) ? mix(baseLit, vec3(1.0, 0.96, 0.88), warmC * 0.25) : mix(uBodyLit, baseLit, 0.35);
      shad = (accM > 0.2) ? baseShad : mix(uBodyShad, baseShad, 0.35);
    }
#elif PAOPAO_FIXED == 2 || PAOPAO_FIXED == 5
    {
      float redC = clamp((base.r - base.b) * 2.2, 0.0, 1.0);
      vec3 rLit = (PAOPAO_FIXED == 5) ? vec3(0.937, 0.267, 0.329) : vec3(0.898, 0.259, 0.212);
      vec3 rShad = (PAOPAO_FIXED == 5) ? vec3(0.573, 0.067, 0.125) : vec3(0.557, 0.078, 0.071);
      lit = mix(mix(base, vec3(1.0), 0.35), rLit, redC);
      shad = mix(base * vec3(0.895, 0.870, 0.850), rShad, redC * 0.80);
    }
#elif PAOPAO_FIXED == 6
    {
      lit = mix(base, vec3(1.0), 0.32);
      shad = base * vec3(0.880, 0.872, 0.862);
    }
#else
    {
      lit = mix(base, vec3(1.0), 0.35);
      shad = base * vec3(0.855, 0.885, 0.915);
    }
#endif
  } else if (mat == 2) {
#if PAOPAO_FIXED == 0 || PAOPAO_FIXED == 4
    {
      float tipGlow = smoothstep(0.55, 0.95, clamp(aux, 0.0, 1.0)) * 0.22;
      base = mix(uAccentBase, uAccentLit, tipGlow);
      lit = uAccentLit;
      shad = uAccentShad;
    }
#elif PAOPAO_FIXED == 6
    {
      float tipGlow = smoothstep(0.55, 0.95, clamp(aux, 0.0, 1.0)) * 0.14;
      base = mix(vec3(0.529, 0.525, 0.514), vec3(0.651, 0.647, 0.631), tipGlow);
      lit = vec3(0.651, 0.647, 0.631);
      shad = vec3(0.361, 0.357, 0.345);
    }
#elif PAOPAO_FIXED == 2 || PAOPAO_FIXED == 5
    {
      float tipGlow = smoothstep(0.55, 0.95, clamp(aux, 0.0, 1.0)) * 0.25;
      base = (uUseCustomAccent > 0.5) ? uAccentBase : mix(uAccentBase, vec3(0.91, 0.35, 0.20), tipGlow);
      lit = uAccentLit;
      shad = uAccentShad;
    }
#elif PAOPAO_FIXED == 3
    {
      float g = smoothstep(0.24, 0.86, clamp(aux, 0.0, 1.0));
      vec3 loB = vec3(0.682, 0.714, 0.737), loL = vec3(0.816, 0.843, 0.863), loS = vec3(0.490, 0.522, 0.545);
      vec3 hiB = (uUseCustomAccent > 0.5) ? mix(vec3(0.235, 0.251, 0.271), uAccentShad, 0.55) : vec3(0.235, 0.251, 0.271);
      vec3 hiL = (uUseCustomAccent > 0.5) ? mix(vec3(0.345, 0.369, 0.392), uAccentBase, 0.55) : vec3(0.345, 0.369, 0.392);
      vec3 hiS = (uUseCustomAccent > 0.5) ? mix(vec3(0.133, 0.145, 0.157), uAccentShad, 0.65) : vec3(0.133, 0.145, 0.157);
      base = mix(loB, hiB, g); lit = mix(loL, hiL, g); shad = mix(loS, hiS, g);
    }
#else
    {
      float g = clamp(aux, 0.0, 1.0);
      vec3 yelB = vec3(0.906, 0.820, 0.239), yelL = vec3(0.961, 0.890, 0.392), yelS = vec3(0.761, 0.667, 0.133);
      vec3 hMid = vec3(0.557, 0.584, 0.847);
      if (g < 0.54) { base = yelB; lit = yelL; shad = yelS; }
      else if (g < 0.68) {
        float t = smoothstep(0.54, 0.68, g);
        base = mix(yelB, hMid, t); lit = mix(yelL, uAccentLit, t * 0.7); shad = mix(yelS, uAccentShad, t * 0.6);
      } else {
        float t = smoothstep(0.68, 0.82, g);
        base = mix(hMid, uAccentBase, t); lit = mix(hMid, uAccentLit, t); shad = uAccentShad;
      }
    }
#endif
  } else if (mat == 3) {
#if PAOPAO_FIXED == 0
    {
      float qy = pLocal.y * uScaleInv.y;
      float gr = 0.5 + 0.5 * sin(qy * 215.0);
      base = mix(vec3(0.549, 0.071, 0.071), vec3(0.816, 0.149, 0.141), 0.50 + 0.50 * gr);
      lit = vec3(0.922, 0.275, 0.243);
      shad = vec3(0.549, 0.071, 0.071);
    }
#elif PAOPAO_FIXED == 2
    {
      base = vec3(0.949, 0.878, 0.690); lit = vec3(1.0, 0.969, 0.847); shad = vec3(0.737, 0.643, 0.431);
      isGlossyBead = true;
    }
#elif PAOPAO_FIXED == 3
    {
      if (pLocal.x < 0.0) {
        base = vec3(0.965, 0.863, 0.259); lit = vec3(1.0, 0.949, 0.510); shad = vec3(0.800, 0.651, 0.094);
      } else {
        base = vec3(0.404, 0.522, 0.776); lit = vec3(0.561, 0.663, 0.894); shad = vec3(0.267, 0.361, 0.588);
      }
      isGlossyBead = true;
    }
#elif PAOPAO_FIXED == 4
    {
      base = vec3(0.420, 0.714, 0.949); lit = vec3(0.651, 0.847, 1.000); shad = vec3(0.220, 0.478, 0.753);
      isGlossyBead = true;
    }
#elif PAOPAO_FIXED == 6
    {
      vec3 q = vec3(pLocal.x * uScaleInv.x, pLocal.y * uScaleInv.y, pLocal.z * uScaleInv.x);
      vec3 pb = mulT3(uRightBeadBasis, q - uRightBeadCenter);
      float ang = (abs(pb.x) + abs(pb.z) < 1e-6) ? 0.0 : atan(pb.z, pb.x);
      float fk = mod(floor(ang * (13.0 / TAU) + 0.5) + 13.0, 13.0);
      bool isWhite = (abs(fk - 1.0) < 0.5 || abs(fk - 5.0) < 0.5 || abs(fk - 9.0) < 0.5)
        && sdBeadRing13(pb, 0.232, 0.052) <= sdTorusY(pb, 0.232, 0.013) + 0.004;
      if (isWhite) {
        base = vec3(0.953, 0.949, 0.933); lit = vec3(1.0); shad = vec3(0.773, 0.765, 0.737);
      } else {
        base = vec3(0.118, 0.122, 0.133); lit = vec3(0.294, 0.306, 0.329); shad = vec3(0.047, 0.051, 0.055);
      }
      isGlossyBead = true;
    }
#else
    {
      base = vec3(0.894, 0.925, 0.914); lit = vec3(1.0); shad = vec3(0.671, 0.741, 0.722);
      isGlossyBead = true;
    }
#endif
  } else if (mat == 7) {
    if (PAOPAO_FIXED == 0) { base = vec3(0.816, 0.149, 0.141); lit = vec3(0.922, 0.275, 0.243); shad = vec3(0.549, 0.071, 0.071); }
    else if (PAOPAO_FIXED == 2) { base = vec3(0.471, 0.102, 0.094); lit = vec3(0.627, 0.157, 0.141); shad = uOutlineCol; }
    else if (PAOPAO_FIXED == 3) { base = vec3(0.404, 0.522, 0.776); lit = vec3(0.561, 0.663, 0.894); shad = vec3(0.267, 0.361, 0.588); }
    else if (PAOPAO_FIXED == 4 && length(pLocal * uScaleInv.xyx - uLeftCordCenter) < 0.227) {
      base = vec3(0.902, 0.710, 0.227); lit = vec3(0.973, 0.847, 0.408); shad = vec3(0.690, 0.502, 0.106);
      isGlossyBead = true;
    }
    else if (PAOPAO_FIXED == 4) { base = vec3(0.494, 0.302, 0.169); lit = vec3(0.659, 0.427, 0.259); shad = vec3(0.306, 0.173, 0.082); }
    else if (PAOPAO_FIXED == 6) {
      vec3 q = vec3(pLocal.x * uScaleInv.x, pLocal.y * uScaleInv.y, pLocal.z * uScaleInv.x);
      vec2 wb = evalWangTailStrap(q);
      if (wb.y < wb.x + 0.004) {
        base = vec3(0.788, 0.651, 0.322); lit = vec3(0.929, 0.824, 0.510); shad = vec3(0.549, 0.431, 0.165);
      } else {
        base = vec3(0.110, 0.114, 0.125); lit = vec3(0.290, 0.302, 0.329); shad = vec3(0.043, 0.047, 0.051);
      }
      isGlossyBead = true;
    }
    else { base = vec3(0.941, 0.953, 0.961); lit = vec3(1.0); shad = vec3(0.753, 0.796, 0.831); }
  } else if (mat == 8) {
    vec3 q = vec3(pLocal.x * uScaleInv.x, pLocal.y * uScaleInv.y, pLocal.z * uScaleInv.x);
    vec3 pt = mulT3(uLeftTagBasis, q - uLeftTagAnchor);
#if PAOPAO_FIXED == 0
    {
      float py = pt.y + 0.209;
      float pz = pt.z;
      float splitW = max(0.009, aaWorld * 1.35);
      float goldFrac = smoothstep(0.052 - splitW, 0.052 + splitW, py);
      vec3 rB = vec3(0.878, 0.208, 0.169), rL = vec3(0.961, 0.337, 0.290), rS = vec3(0.651, 0.110, 0.082);
      vec3 gB = vec3(0.910, 0.745, 0.259), gL = vec3(0.973, 0.847, 0.416), gS = vec3(0.722, 0.553, 0.133);
      base = mix(rB, gB, goldFrac); lit = mix(rL, gL, goldFrac); shad = mix(rS, gS, goldFrac);
      if (goldFrac > 0.1) {
        vec2 gp = vec2(pz, py);
        float dG = min(
          min(sdSeg2D(gp, vec2(-0.052, 0.174), vec2( 0.048, 0.174)),
              sdSeg2D(gp, vec2( 0.048, 0.174), vec2(-0.048, 0.110))),
          min(sdSeg2D(gp, vec2(-0.048, 0.110), vec2( 0.050, 0.110)),
              sdSeg2D(gp, vec2( 0.050, 0.110), vec2(-0.015, 0.066)))
        ) - 0.014;
        float gA = (1.0 - smoothstep(-splitW, splitW, dG)) * goldFrac;
        base = mix(base, rB, gA); lit = mix(lit, rL, gA); shad = mix(shad, rS, gA);
        float dEye = length(vec2(pz, py - 0.186)) - 0.013;
        float eyeA = 1.0 - smoothstep(-splitW * 0.6, splitW * 0.6, dEye);
        base = mix(base, vec3(0.32, 0.18, 0.10), eyeA * 0.85);
      }
      float stitchA = 1.0 - smoothstep(0.0, max(0.009, aaWorld * 1.15), aux);
      base = mix(base, vec3(0.95, 0.94, 0.91), stitchA * 0.68);
    }
#elif PAOPAO_FIXED == 2
    {
      float py = pt.y + 0.192;
      float pz = pt.z;
      float splitW = max(0.010, aaWorld * 1.4);
      float goldFrac = smoothstep(0.052 - splitW, 0.052 + splitW, py);
      vec3 rB = vec3(0.804, 0.149, 0.125), rL = vec3(0.910, 0.271, 0.220), rS = vec3(0.549, 0.075, 0.067);
      vec3 gB = vec3(0.886, 0.729, 0.290), gL = vec3(0.957, 0.831, 0.424), gS = vec3(0.659, 0.522, 0.157);
      base = mix(rB, gB, goldFrac); lit = mix(rL, gL, goldFrac); shad = mix(rS, gS, goldFrac);
      if (goldFrac > 0.1) {
        vec2 gp = vec2(pz, py);
        float dSeal = min(
          sdSeg2D(gp, vec2(-0.036, 0.146), vec2(0.036, 0.146)),
          min(sdSeg2D(gp, vec2(0.0, 0.166), vec2(0.0, 0.088)),
              sdSeg2D(gp, vec2(-0.032, 0.104), vec2(0.032, 0.104)))
        ) - 0.010;
        float sA = (1.0 - smoothstep(-splitW, splitW, dSeal)) * goldFrac * 0.85;
        base = mix(base, rB, sA); lit = mix(lit, rL, sA);
      }
      base = mix(base, uOutlineCol, (1.0 - smoothstep(0.0, splitW * 1.15, abs(py - 0.052))) * 0.55);
    }
#elif PAOPAO_FIXED == 3
    {
      float py = pt.y + 0.189;
      float splitW = max(0.009, aaWorld * 1.35);
      float blueFrac = smoothstep(0.096 - splitW, 0.096 + splitW, py);
      base = mix(vec3(0.973, 0.882, 0.306), vec3(0.404, 0.522, 0.776), blueFrac);
      lit  = mix(vec3(1.000, 0.957, 0.549), vec3(0.561, 0.663, 0.894), blueFrac);
      shad = mix(vec3(0.808, 0.671, 0.102), vec3(0.267, 0.361, 0.588), blueFrac);
      base = mix(base, uOutlineCol, (1.0 - smoothstep(0.0, splitW * 1.25, abs(py - 0.096))) * 0.78);
    }
#elif PAOPAO_FIXED == 4
    {
      if (aux < 0.5) {
        float ang = (abs(pt.x) + abs(pt.z) < 1e-5) ? 0.0 : atan(pt.z, pt.x);
        float rib = 0.5 + 0.5 * cos(ang * 6.0);
        base = mix(vec3(0.859, 0.565, 0.322), vec3(0.957, 0.714, 0.478), rib * 0.14);
        lit = vec3(0.957, 0.714, 0.478);
        shad = vec3(0.620, 0.361, 0.165);
      } else {
        float strand = 0.5 + 0.5 * sin(pLocal.x * 88.0 + pLocal.z * 88.0);
        base = mix(vec3(0.902, 0.710, 0.227), vec3(0.973, 0.847, 0.408), strand * 0.24);
        lit = vec3(0.973, 0.847, 0.408);
        shad = vec3(0.690, 0.502, 0.106);
      }
    }
#elif PAOPAO_FIXED == 6
    {
      if (aux > 0.5) {
        base = mix(vec3(0.714, 0.710, 0.694), vec3(0.839, 0.835, 0.816), 0.20);
        lit = vec3(0.839, 0.835, 0.816);
        shad = vec3(0.510, 0.506, 0.490);
      } else {
        float rib = 0.5 + 0.5 * sin(pt.z * 92.0);
        base = mix(vec3(0.510, 0.506, 0.490), vec3(0.714, 0.710, 0.694), 0.72 + 0.28 * rib);
        lit = vec3(0.839, 0.835, 0.816);
        shad = vec3(0.510, 0.506, 0.490);
      }
    }
#else
    {
      float py = pt.y + 0.232;
      float hemW = max(0.009, aaWorld * 1.3);
      float hemA = 1.0 - smoothstep(-hemW, hemW, abs(py + 0.182) - 0.011);
      base = mix(vec3(0.875, 0.271, 0.141), vec3(0.906, 0.820, 0.239), hemA * 0.80);
      lit  = mix(vec3(0.941, 0.361, 0.212), vec3(0.969, 0.902, 0.408), hemA * 0.80);
      shad = mix(vec3(0.698, 0.188, 0.086), vec3(0.753, 0.659, 0.125), hemA * 0.80);
    }
#endif
  } else if (mat == 4 || mat == 5) {
    if (PAOPAO_FIXED == 1) {
      base = vec3(0.906, 0.820, 0.239); lit = vec3(0.969, 0.902, 0.408); shad = vec3(0.753, 0.659, 0.125);
    } else if (PAOPAO_FIXED == 6 && mat == 5) {
      vec3 q = vec3(pLocal.x * uScaleInv.x, pLocal.y * uScaleInv.y, pLocal.z * uScaleInv.x);
      float d0 = sdEllipsoid(q - uFootC[0], uFootR[0]);
      float d1 = sdEllipsoid(q - uFootC[1], uFootR[1]);
      float d2 = sdEllipsoid(q - uFootC[2], uFootR[2]);
      float d3 = sdEllipsoid(q - uFootC[3], uFootR[3]);
      if (d0 <= min(d1, min(d2, d3)) + 1e-4) {
        base = vec3(0.486, 0.482, 0.471); lit = vec3(0.608, 0.604, 0.588); shad = vec3(0.329, 0.325, 0.314);
      } else {
        base = vec3(0.941, 0.867, 0.831); lit = vec3(0.980, 0.941, 0.918); shad = vec3(0.824, 0.729, 0.690);
      }
    } else {
      base = uAccentBase; lit = uAccentLit; shad = uAccentShad;
    }
  } else if (mat == 6) {
    if (PAOPAO_FIXED == 3 && uUseCustomAccent < 0.5) {
      base = vec3(0.282, 0.302, 0.322); lit = vec3(0.400, 0.427, 0.455); shad = vec3(0.169, 0.180, 0.196);
    } else if (PAOPAO_FIXED == 6) {
      base = vec3(0.404, 0.408, 0.384); lit = vec3(0.518, 0.522, 0.494); shad = vec3(0.275, 0.278, 0.259);
    } else {
      base = uAccentBase; lit = uAccentLit; shad = uAccentShad;
    }
    if (aux > 0.02) {
      base = mix(base, uAccentSwirl, aux * 0.88);
      lit = mix(lit, shad, aux * 0.78);
    }
  }

  vec3 c = base;
  if (uLit > 0.5) {
    float ndl = dot(nLocal, uLightDirLocal);
    float wrap = clamp(ndl * 0.55 + 0.55, 0.0, 1.0);
    float shadeBand = mix(wrap, smoothstep(0.18, 0.78, wrap), 0.45);
    float bellyAO = smoothstep(-0.85, 0.25, nLocal.y);
    float totalLit = clamp(shadeBand * ao * mix(0.75, 1.0, bellyAO), 0.0, 1.0);
    c = (totalLit < 0.68) ? mix(shad, base, totalLit / 0.68) : mix(base, lit, (totalLit - 0.68) / 0.32);

    float ndv = clamp(-dot(nCam, rdCam), 0.0, 1.0);
    float rim = pow(1.0 - ndv, 2.8) * smoothstep(-0.2, 0.7, nCam.y);
    c = mix(c, lit, rim * (isGlossyBead ? 0.50 : ((PAOPAO_FIXED == 0) ? 0.28 : 0.22)));

    if (isGlossyBead) {
      vec3 halfV = normalize(uLightDirLocal - rdLocal);
      float spec = pow(clamp(dot(nLocal, halfV), 0.0, 1.0), 32.0);
      c = mix(c, vec3(1.0), spec * 0.95);
      c = mix(c, uOutlineCol, smoothstep(0.42, 0.12, ndv) * 0.38);
    }
  }
  c = mix(c, base, keepUnshaded);

  if (mat == 8 && PAOPAO_FIXED != 0 && PAOPAO_FIXED != 4 && PAOPAO_FIXED != 6) {
    c = mix(c, uOutlineCol, (1.0 - smoothstep(0.0, max(0.010, aaWorld * 1.15), aux)) * ((PAOPAO_FIXED == 3) ? 0.78 : 0.62));
  }

  float seamW = max(0.011, aaWorld * 1.25);
  if (seamDist < seamW && otherMat != 0 && uOutlineScale > 0.05) {
    int op = (otherMat == 2) ? 1 : (otherMat == 3) ? 2 : (otherMat == 4) ? 3 : (otherMat == 5) ? 4 : (otherMat == 6) ? 5 : ((otherMat == 7 || otherMat == 8) ? 6 : 0);
    vec3 n2 = calcNormal(pLocal, op, otherDist);
    float ndot = dot(nLocal, n2);
    if (ndot < 0.65) {
      float trueSeam = seamDist / max(length(nLocal - n2), 0.35);
      if (trueSeam < seamW) {
        float seamA = (1.0 - smoothstep(0.0, seamW, trueSeam)) * smoothstep(0.65, 0.25, ndot);
        c = mix(c, uOutlineCol, seamA * 0.48 * min(1.0, uOutlineScale));
      }
    }
  }
  return c;
}

vec4 evalTrail(vec2 cp) {
  float vis = uTrailInfo.w;
  if (vis <= 0.01) return vec4(0.0);
  vec2 d = cp - uTrailInfo.xy;
  float lx = dot(d, uTrailAxes.xy);
  float ly = dot(d, uTrailAxes.zw);
  float L = uTrailInfo.z;
  float aa = uInvPxPerUnit * 1.4;
  float fxPhase = uFxExtra.x;

#if PAOPAO_FIXED == 0
  {
    if (lx < -0.10 || lx > 1.05 * L + 0.08 || abs(ly) > 0.48) return vec4(0.0);
    float ph = fxPhase * 15.0;
    float w1 = 0.055 * sin(lx * 7.5 - ph);
    float w2 = 0.032 * cos(lx * 11.0 - ph * 1.25);
    float dInk = sdTaperedSeg2D(vec2(lx, ly - w1), vec2(0.0, 0.0), vec2(0.94 * L, 0.02 + w2), 0.175, 0.022);
    float dTeal = sdTaperedSeg2D(vec2(lx, ly - w1 * 0.8), vec2(0.04, 0.035), vec2(0.80 * L, 0.05 + w2), 0.105, 0.014);
    float dGold = sdTaperedSeg2D(vec2(lx, ly - w1 * 1.15), vec2(0.08, -0.045), vec2(0.68 * L, -0.03 - w2 * 0.6), 0.048, 0.008);
    float dDrops = 1e5;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float u = fract(fxPhase * 2.1 + fi * 0.25);
      float sx = mix(0.42, 0.96, u) * L;
      float sy = ((mod(fi, 2.0) > 0.5) ? 0.21 : -0.19) + 0.05 * sin(u * TAU + fi * 1.6);
      float sr = mix(0.046, 0.016, u);
      dDrops = min(dDrops, length(vec2(lx - sx, ly - sy)) - sr);
    }
    float dAll = min(dInk, dDrops);
    float stickPad = (uStickerBorder > 0.5) ? 0.030 : 0.012;
    float outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return vec4(0.0);
    float invO = 1.0 / max(outA, 1e-4);
    vec3 c = (uStickerBorder > 0.5) ? mix(uStickerCol, vec3(0.16, 0.20, 0.24), (1.0 - smoothstep(-aa, aa, dAll)) * invO) : vec3(0.16, 0.20, 0.24);
    c = mix(c, uAccentLit, (1.0 - smoothstep(-aa, aa, dTeal)) * invO * 0.92);
    c = mix(c, vec3(0.965, 0.831, 0.400), (1.0 - smoothstep(-aa, aa, dGold)) * invO * 0.95);
    return vec4(c, outA * vis * 0.94);
  }
#endif
#if PAOPAO_FIXED == 2 || PAOPAO_FIXED == 5
  {
    if (lx < -0.14 || lx > 1.04 * L + 0.08 || abs(ly) > 0.52) return vec4(0.0);
    float ph = fxPhase * 19.0;
    float s1 = sin(ph), c1 = cos(ph * 0.85);
    float s2 = sin(ph * 1.35 + 1.1), c2 = cos(ph * 1.20 + 0.6);
    float s3 = sin(ph * 1.55 + 2.4);
    vec2 lp = vec2(lx, ly);
    float dJet = smin(
      sdTaperedSeg2D(lp, vec2(0.0, 0.0), vec2(0.46 * L, 0.01 + 0.025 * s1), 0.175, 0.242),
      sdTaperedSeg2D(lp, vec2(0.38 * L, 0.01 + 0.02 * s1), vec2((0.88 + 0.06 * s2) * L, 0.04 + 0.055 * c1), 0.210, 0.016),
      0.072
    );
    float dLicks = min(
      sdTaperedSeg2D(lp, vec2(0.26 * L,  0.10), vec2((0.65 + 0.06 * c2) * L,  0.31 + 0.045 * s2), 0.114, 0.014),
      min(sdTaperedSeg2D(lp, vec2(0.28 * L, -0.09), vec2((0.68 + 0.05 * s1) * L, -0.25 + 0.040 * c2), 0.104, 0.014),
          sdTaperedSeg2D(lp, vec2(0.52 * L,  0.07), vec2((0.90 + 0.06 * s3) * L,  0.22 + 0.045 * c1), 0.078, 0.012))
    );
    float dFlame = smin(dJet, dLicks, 0.046);
    float dMid = sdTaperedSeg2D(lp, vec2(0.02, 0.0), vec2((0.76 + 0.05 * s2) * L, 0.025 + 0.035 * c1), 0.145, 0.018);
    float dGold = sdTaperedSeg2D(lp, vec2(0.04, 0.0), vec2((0.63 + 0.04 * s1) * L, 0.01 + 0.02 * c1), 0.118, 0.016);
    float dHot = sdTaperedSeg2D(lp, vec2(0.06, 0.0), vec2((0.45 + 0.025 * s2) * L, 0.0), 0.084, 0.014);
    float dSparks = 1e5;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float u = fract(fxPhase * 2.4 + fi * 0.25);
      float sx = mix(0.54, 0.93, u) * L;
      float sy = ((mod(fi, 2.0) > 0.5) ? 0.23 : -0.19) + 0.045 * sin(u * TAU + fi * 1.7);
      float sr = mix(0.050, 0.015, u);
      dSparks = min(dSparks, sdTaperedSeg2D(lp, vec2(sx - sr * 0.85, sy), vec2(sx + sr * 0.85, sy + sr * 0.25), sr, sr * 0.55));
    }
    float dAll = min(dFlame, dSparks);
    float stickPad = (uStickerBorder > 0.5) ? 0.034 : 0.015;
    float outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return vec4(0.0);
    float invO = 1.0 / max(outA, 1e-4);
    vec3 c = (uStickerBorder > 0.5) ? mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.015)) * invO) : uOutlineCol;
    c = mix(c, vec3(0.90, 0.20, 0.13), (1.0 - smoothstep(-aa, aa, dFlame)) * invO);
    c = mix(c, vec3(0.95, 0.31, 0.13), (1.0 - smoothstep(-aa, aa, dSparks)) * invO);
    c = mix(c, vec3(1.00, 0.51, 0.12), (1.0 - smoothstep(-aa, aa, dMid)) * invO);
    c = mix(c, vec3(1.00, 0.90, 0.34), (1.0 - smoothstep(-aa, aa, dGold)) * invO);
    c = mix(c, vec3(1.00, 0.98, 0.78), (1.0 - smoothstep(-aa, aa, dHot)) * invO);
    return vec4(c, outA * vis);
  }
#endif
#if PAOPAO_FIXED == 3
  {
    if (lx < -0.10 || lx > 1.06 * L + 0.08 || abs(ly) > 0.48) return vec4(0.0);
    float ph = fxPhase * 17.5;
    float w1 = 0.056 * sin(lx * 8.2 - ph);
    float w2 = 0.032 * cos(lx * 12.2 - ph * 1.3);
    float dCyan = sdTaperedSeg2D(vec2(lx, ly - w1), vec2(0.0, 0.0), vec2(0.96 * L, 0.02 + w2), 0.178, 0.022);
    float dInk = sdTaperedSeg2D(vec2(lx, ly - w1 * 0.95), vec2(0.03, -0.020), vec2(0.84 * L, -0.01 + w2 * 0.9), 0.092, 0.014);
    float dGreen = sdTaperedSeg2D(vec2(lx, ly - w1 * 0.82), vec2(0.05, 0.052), vec2(0.76 * L, 0.06 + w2), 0.072, 0.012);
    float dGold = sdTaperedSeg2D(vec2(lx, ly - w1 * 1.15), vec2(0.07, -0.058), vec2(0.66 * L, -0.045 - w2 * 0.6), 0.036, 0.008);
    float dSparks = 1e5;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float u = fract(fxPhase * 2.5 + fi * 0.25);
      float sx = mix(0.38, 0.98, u) * L;
      float sy = ((mod(fi, 2.0) > 0.5) ? 0.22 : -0.20) + 0.055 * sin(u * TAU + fi * 1.7);
      float sr = mix(0.048, 0.018, u);
      dSparks = min(dSparks, (abs(lx - sx) + abs(ly - sy)) * 0.707 - sr);
    }
    float dAll = min(dCyan, dSparks);
    float stickPad = (uStickerBorder > 0.5) ? 0.028 : 0.012;
    float outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return vec4(0.0);
    float invO = 1.0 / max(outA, 1e-4);
    vec3 c = (uStickerBorder > 0.5) ? mix(uStickerCol, vec3(0.522, 0.863, 0.957), (1.0 - smoothstep(-aa, aa, dAll)) * invO) : vec3(0.522, 0.863, 0.957);
    c = mix(c, vec3(0.18, 0.21, 0.25), (1.0 - smoothstep(-aa, aa, dInk)) * invO * 0.88);
    c = mix(c, vec3(0.718, 0.875, 0.624), (1.0 - smoothstep(-aa, aa, dGreen)) * invO * 0.94);
    c = mix(c, vec3(1.000, 0.957, 0.549), (1.0 - smoothstep(-aa, aa, dGold)) * invO * 0.96);
    c = mix(c, vec3(0.973, 0.882, 0.306), (1.0 - smoothstep(-aa, aa, dSparks)) * invO * 0.96);
    return vec4(c, outA * vis * 0.95);
  }
#endif
#if PAOPAO_FIXED == 4
  {
    if (lx < -0.10 || lx > 1.06 * L + 0.08 || abs(ly) > 0.48) return vec4(0.0);
    float ph = fxPhase * 15.5;
    float w1 = 0.056 * sin(lx * 7.8 - ph);
    float w2 = 0.032 * cos(lx * 11.4 - ph * 1.25);
    float dBlue = sdTaperedSeg2D(vec2(lx, ly - w1), vec2(0.0, 0.0), vec2(0.96 * L, 0.02 + w2), 0.176, 0.022);
    float dMist = sdTaperedSeg2D(vec2(lx, ly - w1 * 0.85), vec2(0.04, 0.042), vec2(0.82 * L, 0.05 + w2), 0.100, 0.015);
    float dLav = sdTaperedSeg2D(vec2(lx, ly - w1 * 1.12), vec2(0.06, -0.048), vec2(0.72 * L, -0.04 - w2 * 0.7), 0.064, 0.010);
    float dSparks = 1e5;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float u = fract(fxPhase * 2.2 + fi * 0.25);
      float sx = mix(0.40, 0.98, u) * L;
      float sy = ((mod(fi, 2.0) > 0.5) ? 0.22 : -0.20) + 0.05 * sin(u * TAU + fi * 1.7);
      float sr = mix(0.046, 0.016, u);
      dSparks = min(dSparks, (abs(lx - sx) + abs(ly - sy)) * 0.707 - sr);
    }
    float dAll = min(dBlue, dSparks);
    float stickPad = (uStickerBorder > 0.5) ? 0.028 : 0.012;
    float outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return vec4(0.0);
    float invO = 1.0 / max(outA, 1e-4);
    vec3 c = (uStickerBorder > 0.5) ? mix(uStickerCol, uAccentBase, (1.0 - smoothstep(-aa, aa, dAll)) * invO) : uAccentBase;
    c = mix(c, uBodyLit, (1.0 - smoothstep(-aa, aa, dMist)) * invO * 0.90);
    c = mix(c, uEyeColTop, (1.0 - smoothstep(-aa, aa, dLav)) * invO * 0.88);
    c = mix(c, vec3(0.973, 0.847, 0.408), (1.0 - smoothstep(-aa, aa, dSparks)) * invO * 0.96);
    return vec4(c, outA * vis * 0.94);
  }
#endif
#if PAOPAO_FIXED == 6
  {
    if (lx < -0.10 || lx > 1.06 * L + 0.08 || abs(ly) > 0.48) return vec4(0.0);
    float ph = fxPhase * 15.0;
    float w1 = 0.052 * sin(lx * 7.6 - ph);
    float w2 = 0.030 * cos(lx * 11.2 - ph * 1.25);
    float dInk = sdTaperedSeg2D(vec2(lx, ly - w1), vec2(0.0, 0.0), vec2(0.94 * L, 0.02 + w2), 0.172, 0.022);
    float dPaper = sdTaperedSeg2D(vec2(lx, ly - w1 * 0.85), vec2(0.04, 0.040), vec2(0.80 * L, 0.05 + w2), 0.095, 0.015);
    float dGold = sdTaperedSeg2D(vec2(lx, ly - w1 * 1.15), vec2(0.06, -0.044), vec2(0.70 * L, -0.035 - w2 * 0.65), 0.046, 0.008);
    float dBlackStones = 1e5, dWhiteStones = 1e5;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float u = fract(fxPhase * 2.1 + fi * 0.25);
      float sx = mix(0.40, 0.96, u) * L;
      float sy = ((mod(fi, 2.0) > 0.5) ? 0.22 : -0.20) + 0.048 * sin(u * TAU + fi * 1.7);
      float sr = mix(0.052, 0.020, u);
      float dd = length(vec2(lx - sx, ly - sy)) - sr;
      if (mod(fi, 2.0) > 0.5) dWhiteStones = min(dWhiteStones, dd);
      else dBlackStones = min(dBlackStones, dd);
    }
    float dAll = min(dInk, min(dBlackStones, dWhiteStones));
    float stickPad = (uStickerBorder > 0.5) ? 0.028 : 0.012;
    float outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return vec4(0.0);
    float invO = 1.0 / max(outA, 1e-4);
    vec3 c = (uStickerBorder > 0.5) ? mix(uStickerCol, vec3(0.16, 0.16, 0.17), (1.0 - smoothstep(-aa, aa, dAll)) * invO) : vec3(0.16, 0.16, 0.17);
    c = mix(c, uBodyLit, (1.0 - smoothstep(-aa, aa, dPaper)) * invO * 0.90);
    c = mix(c, vec3(0.898, 0.710, 0.369), (1.0 - smoothstep(-aa, aa, dGold)) * invO * 0.96);
    c = mix(c, uOutlineCol, (1.0 - smoothstep(-aa, aa, dWhiteStones - 0.012)) * invO * 0.85);
    c = mix(c, vec3(0.953, 0.949, 0.933), (1.0 - smoothstep(-aa, aa, dWhiteStones)) * invO * 0.98);
    c = mix(c, vec3(0.118, 0.122, 0.133), (1.0 - smoothstep(-aa, aa, dBlackStones)) * invO * 0.98);
    return vec4(c, outA * vis * 0.94);
  }
#endif
  if (lx < 0.0 || lx > 0.98 * L || abs(ly) > 0.34) return vec4(0.0);
  float ty = ly - 0.055 * sin(lx * 7.5 - fxPhase * 14.0);
  if (abs(ty) > 0.23) return vec4(0.0);
  float u = (ty + 0.23) / 0.46;
  vec3 c = (u < 0.25) ? vec3(0.596, 0.847, 0.961) : (u < 0.5) ? vec3(0.722, 0.902, 0.690) : (u < 0.75) ? vec3(0.984, 0.894, 0.510) : vec3(0.973, 0.659, 0.722);
  float fadeX = smoothstep(0.04, 0.20 * L, lx) * (1.0 - smoothstep(0.66 * L, 0.96 * L, lx));
  float fadeY = 1.0 - smoothstep(0.19, 0.23, abs(ty));
  return vec4(c, fadeX * fadeY * 0.85 * vis);
}

vec4 evalPillowBg(vec2 cp) {
  if (uFxVals.x <= 0.10) return vec4(0.0);
  float aa = uInvPxPerUnit * 1.4;
  vec2 p = vec2((cp.x - uPillow.x) * uPillow.z, cp.y - uPillow.y);
  float env = clamp(uFxVals.x, 0.0, 1.0);
#if PAOPAO_FIXED == 0
  {
    if (abs(p.x) >= 1.25 || abs(p.y) >= 0.68) return vec4(0.0);
    float sx0 = p.x * 0.978 - p.y * 0.208;
    float sy = p.x * 0.208 + p.y * 0.978;
    float sx = sx0 / max(0.75, 1.0 - sy * 0.16);
    vec2 sp = vec2(sx, sy);

    vec2 qb = abs(vec2(sx - 0.17, sy + 0.02)) - vec2(0.77, 0.25);
    float dSheet = length(max(qb, 0.0)) + min(max(qb.x, qb.y), 0.0) - 0.020;
    float dRoll = sdTaperedSeg2D(sp, vec2(0.96, -0.24), vec2(0.96, 0.20), 0.092, 0.092);
    float dWood = min(
      sdTaperedSeg2D(sp, vec2(0.96, -0.36), vec2(0.96, 0.32), 0.036, 0.036),
      sdTaperedSeg2D(sp, vec2(-0.63, -0.35), vec2(-0.63, 0.31), 0.032, 0.032)
    );
    float dAll = min(dSheet, min(dRoll, dWood));
    float stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.036)) * env;
    if (stickA <= 0.01) return vec4(0.0);
    float invS = 1.0 / max(stickA, 1e-4);
    vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.016)) * env * invS);

    float woodA = (1.0 - smoothstep(-aa, aa, dWood)) * env;
    if (woodA > 0.005) {
      float isCap = smoothstep(0.28, 0.31, abs(sy + 0.02));
      float rodShade = smoothstep(-0.04, 0.04, (sx > 0.0) ? (sx - 0.96) : (sx + 0.63));
      vec3 woodCol = mix(vec3(0.20, 0.16, 0.14), vec3(0.38, 0.31, 0.26), rodShade);
      vec3 capCol = mix(uAccentShad, uAccentLit, rodShade);
      c = mix(c, mix(woodCol, capCol, isCap), woodA * invS);
    }

    float sheetA = (1.0 - smoothstep(-aa, aa, dSheet)) * env;
    if (sheetA > 0.005) {
      vec2 iq = abs(vec2(sx - 0.14, sy + 0.02)) - vec2(0.68, 0.195);
      float dInner = length(max(iq, 0.0)) + min(max(iq.x, iq.y), 0.0);
      float paperMask = 1.0 - smoothstep(-aa, aa, dInner);
      float trimLine = 1.0 - smoothstep(0.0, aa + 0.009, abs(dInner));
      vec3 sCol = mix(vec3(0.78, 0.72, 0.57), vec3(0.89, 0.84, 0.70), smoothstep(-0.28, 0.24, sy));
      if (paperMask > 0.01) {
        vec3 pCol = mix(vec3(0.92, 0.88, 0.78), vec3(0.97, 0.94, 0.87), smoothstep(-0.20, 0.18, sy));
        float hFar = 0.02 + 0.095 * sin(sx * 4.8 + 0.3) + 0.042 * cos(sx * 9.8 - 0.5);
        float farA = (1.0 - smoothstep(-aa, aa, sy - hFar)) * smoothstep(-0.18, 0.06, sy);
        pCol = mix(pCol, vec3(0.54, 0.72, 0.74), farA * 0.65);
        float hMid = -0.065 + 0.095 * sin(sx * 5.6 - 2.2) + 0.036 * sin(sx * 11.8 + 0.3);
        float midA = 1.0 - smoothstep(-aa, aa, sy - hMid);
        pCol = mix(pCol, mix(vec3(0.09, 0.42, 0.48), vec3(0.20, 0.65, 0.72), smoothstep(hMid - 0.11, hMid, sy)), midA * 0.88);
        float hNear = -0.150 + 0.052 * cos(sx * 7.4 + 0.2) + 0.020 * sin(sx * 15.5);
        pCol = mix(pCol, vec3(0.17, 0.21, 0.25), (1.0 - smoothstep(-aa, aa, sy - hNear)) * 0.88);
        float sealD = max(abs(sx - 0.73) - 0.036, abs(sy - 0.085) - 0.036);
        pCol = mix(pCol, vec3(0.84, 0.18, 0.15), (1.0 - smoothstep(-aa * 0.7, aa * 0.7, sealD)) * 0.96);
        pCol = mix(pCol, vec3(0.68, 0.63, 0.54), smoothstep(0.75, 0.87, sx) * 0.42);
        sCol = mix(sCol, pCol, paperMask);
      }
      sCol = mix(sCol, vec3(0.58, 0.49, 0.34), trimLine * 0.72);
      c = mix(c, sCol, sheetA * invS);
    }

    float rollInk = (1.0 - smoothstep(-aa, aa, dRoll - 0.014)) * env;
    float rollA = (1.0 - smoothstep(-aa, aa, dRoll)) * env;
    if (rollInk > 0.005) {
      c = mix(c, uOutlineCol, rollInk * invS * 0.88);
      if (rollA > 0.005) {
        float cylLight = smoothstep(-0.085, 0.055, -(sx - 0.96));
        vec3 rCol = mix(vec3(0.75, 0.70, 0.58), vec3(0.96, 0.93, 0.86), cylLight);
        rCol = mix(rCol, uAccentBase, (1.0 - smoothstep(-aa, aa, abs(sy + 0.02) - 0.024)) * 0.90);
        c = mix(c, rCol, rollA * invS);
      }
    }
    return vec4(c, stickA);
  }
#endif
  if (abs(p.x) >= 0.56 || abs(p.y) >= 0.46) return vec4(0.0);
#if PAOPAO_FIXED == 3
  {

    vec2 q = vec2(p.x - 0.06, p.y + 0.02);
    float dMid  = (length(vec2(q.x / 0.125, q.y / 0.172)) - 1.0) * 0.125;
    float dSide = (length(vec2((abs(q.x) - 0.104) / 0.122, q.y / 0.158)) - 1.0) * 0.122;
    float dPump = smin(dMid, dSide, 0.032);
    float dStem = min(
      sdTaperedSeg2D(q, vec2(0.00, 0.145), vec2(0.032, 0.235), 0.034, 0.024),
      sdTaperedSeg2D(q, vec2(0.032, 0.235), vec2(0.095, 0.268), 0.024, 0.015)
    );
    float dVine = sdTaperedSeg2D(q, vec2(-0.015, 0.165), vec2(-0.082, 0.215), 0.015, 0.010);
    float dGreen = min(dStem, dVine);
    float dAll = min(dPump, dGreen);

    float stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.038)) * env;
    if (stickA <= 0.01) return vec4(0.0);
    float invS = 1.0 / max(stickA, 1e-4);
    vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.017)) * env * invS);

    float pumpA = (1.0 - smoothstep(-aa, aa, dPump)) * env;
    if (pumpA > 0.005) {
      vec3 oCol = mix(vec3(0.78, 0.32, 0.07), vec3(0.97, 0.56, 0.14), smoothstep(-0.16, 0.13, q.y));
      float rib1 = abs(abs(q.x) - (0.084 - 0.10 * q.y * q.y));
      float rib2 = abs(abs(q.x) - (0.165 - 0.14 * q.y * q.y));
      float ribA = (1.0 - smoothstep(0.004, 0.018, min(rib1, rib2))) * (1.0 - smoothstep(0.12, 0.165, abs(q.y)));
      oCol = mix(oCol, vec3(0.64, 0.23, 0.05), ribA * 0.72);
      float hi = 1.0 - smoothstep(0.0, 0.060, length(vec2((q.x + 0.04) / 0.85, (q.y - 0.065) / 1.15)));
      oCol = mix(oCol, vec3(1.0, 0.82, 0.42), hi * 0.60);
      c = mix(c, oCol, pumpA * invS);
    }

    float greenInk = (1.0 - smoothstep(-aa, aa, dGreen - 0.013)) * env;
    float greenA = (1.0 - smoothstep(-aa, aa, dGreen)) * env;
    if (greenInk > 0.005) {
      c = mix(c, uOutlineCol, greenInk * invS * 0.85);
      vec3 sCol = mix(vec3(0.22, 0.48, 0.18), vec3(0.46, 0.74, 0.30), smoothstep(0.14, 0.26, q.y));
      c = mix(c, sCol, greenA * invS);
    }
    return vec4(c, stickA);
  }
#endif
#if PAOPAO_FIXED == 1
  {

    vec2 q = vec2(p.x - 0.04, p.y + 0.02);
    float dStalk = min(
      sdTaperedSeg2D(q, vec2(-0.12, -0.15), vec2(0.00, 0.06), 0.024, 0.018),
      sdTaperedSeg2D(q, vec2(-0.10, -0.16), vec2(0.08, 0.02), 0.022, 0.016)
    );
    float dLeaf1 = smin(
      sdTaperedSeg2D(q, vec2(-0.07, -0.08), vec2(-0.16, 0.05), 0.026, 0.020),
      sdTaperedSeg2D(q, vec2(-0.16,  0.05), vec2(-0.20, 0.16), 0.020, 0.007),
      0.025
    );
    float dLeaf2 = smin(
      sdTaperedSeg2D(q, vec2(-0.04, -0.11), vec2(0.11, -0.08), 0.024, 0.018),
      sdTaperedSeg2D(q, vec2( 0.11, -0.08), vec2(0.23, -0.02), 0.018, 0.007),
      0.025
    );
    float dLeaf = min(dLeaf1, dLeaf2);

    float dGrain = length(q - vec2(-0.01, 0.09)) - 0.044;
    dGrain = smin(dGrain, length(q - vec2(0.04, 0.16)) - 0.048, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.11, 0.19)) - 0.050, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.18, 0.17)) - 0.048, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.23, 0.12)) - 0.044, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.26, 0.06)) - 0.038, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.10, 0.12)) - 0.042, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.07, 0.04)) - 0.044, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.14, 0.06)) - 0.046, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.20, 0.02)) - 0.044, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.24,-0.04)) - 0.038, 0.022);
    dGrain = smin(dGrain, length(q - vec2(0.15,-0.02)) - 0.040, 0.022);

    float dTie = sdTaperedSeg2D(q, vec2(-0.11, -0.08), vec2(-0.02, -0.12), 0.026, 0.026);
    float dAll = min(min(dStalk, dLeaf), min(dGrain, dTie));

    float stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.038)) * env;
    if (stickA <= 0.01) return vec4(0.0);
    float invS = 1.0 / max(stickA, 1e-4);
    vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.016)) * env * invS);

    float leafA = (1.0 - smoothstep(-aa, aa, dLeaf)) * env;
    if (leafA > 0.005) {
      vec3 lCol = mix(vec3(0.24, 0.56, 0.22), vec3(0.52, 0.82, 0.36), smoothstep(-0.14, 0.16, q.y));
      c = mix(c, lCol, leafA * invS);
    }
    float stalkA = (1.0 - smoothstep(-aa, aa, dStalk)) * env;
    if (stalkA > 0.005) {
      vec3 stCol = mix(vec3(0.52, 0.64, 0.24), vec3(0.86, 0.78, 0.34), smoothstep(-0.15, 0.06, q.y));
      c = mix(c, stCol, stalkA * invS);
    }
    float grainInk = (1.0 - smoothstep(-aa, aa, dGrain - 0.013)) * env;
    float grainA = (1.0 - smoothstep(-aa, aa, dGrain)) * env;
    if (grainInk > 0.005) {
      c = mix(c, uOutlineCol, grainInk * invS * 0.82);
      if (grainA > 0.005) {
        float seedPat = 0.5 + 0.5 * sin(q.x * 58.0 + q.y * 34.0) * sin(q.y * 56.0 - q.x * 28.0);
        vec3 gCol = mix(vec3(0.82, 0.56, 0.08), vec3(0.99, 0.86, 0.28), smoothstep(-0.06, 0.20, q.y));
        gCol = mix(gCol, vec3(1.0, 0.96, 0.66), seedPat * 0.48);
        gCol = mix(gCol, vec3(0.70, 0.45, 0.06), (1.0 - seedPat) * 0.26);
        c = mix(c, gCol, grainA * invS);
      }
    }
    float tieInk = (1.0 - smoothstep(-aa, aa, dTie - 0.012)) * env;
    float tieA = (1.0 - smoothstep(-aa, aa, dTie)) * env;
    if (tieInk > 0.005) {
      c = mix(c, uOutlineCol, tieInk * invS * 0.85);
      vec3 tCol = mix(vec3(0.698, 0.188, 0.086), vec3(0.941, 0.361, 0.212), smoothstep(-0.14, -0.06, q.y));
      c = mix(c, tCol, tieA * invS);
    }
    return vec4(c, stickA);
  }
#endif
#if PAOPAO_FIXED == 4
  {
    vec2 q = vec2(p.x - 0.05, p.y + 0.02);
    float dBelly = (length(vec2(q.x / 0.175, (q.y + 0.03) / 0.160)) - 1.0) * 0.160;
    float dNeck = sdTaperedSeg2D(q, vec2(0.0, 0.10), vec2(0.0, 0.195), 0.095, 0.078);
    float dRim = sdTaperedSeg2D(q, vec2(-0.072, 0.205), vec2(0.072, 0.205), 0.030, 0.030);
    float dJar = smin(smin(dBelly, dNeck, 0.032), dRim, 0.018);
    float dCap = (length(vec2(q.x / 0.105, (q.y - 0.215) / 0.056)) - 1.0) * 0.056;
    float dAll = min(dJar, dCap);
    float stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.038)) * env;
    if (stickA <= 0.01) return vec4(0.0);
    float invS = 1.0 / max(stickA, 1e-4);
    vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.016)) * env * invS);

    float jarA = (1.0 - smoothstep(-aa, aa, dJar)) * env;
    if (jarA > 0.005) {
      float shadeX = smoothstep(-0.16, 0.12, -q.x);
      float shadeY = smoothstep(-0.18, 0.16, q.y);
      vec3 jCol = mix(vec3(0.52, 0.31, 0.17), vec3(0.84, 0.56, 0.32), clamp(shadeX * 0.55 + shadeY * 0.45, 0.0, 1.0));
      float hi = 1.0 - smoothstep(0.0, 0.068, length(vec2((q.x + 0.062) / 0.78, (q.y - 0.020) / 1.15)));
      jCol = mix(jCol, vec3(0.98, 0.84, 0.64), hi * 0.58);
      float dDia = (abs(q.x - 0.01) + abs(q.y + 0.03)) * 0.707 - 0.072;
      float diaA = 1.0 - smoothstep(-aa, aa, dDia);
      float diaRim = 1.0 - smoothstep(-aa, aa, abs(dDia) - 0.010);
      jCol = mix(jCol, vec3(0.86, 0.22, 0.18), diaA * 0.96);
      jCol = mix(jCol, vec3(0.96, 0.84, 0.42), diaRim * 0.90);
      float dGly = min(
        sdSeg2D(q, vec2(-0.025, -0.005), vec2(0.045, -0.005)),
        min(sdSeg2D(q, vec2(0.010, -0.005), vec2(0.010, -0.060)),
            sdSeg2D(q, vec2(-0.020, -0.042), vec2(0.040, -0.042)))
      ) - 0.010;
      jCol = mix(jCol, vec3(0.16, 0.14, 0.14), (1.0 - smoothstep(-aa, aa, dGly)) * diaA * 0.92);
      c = mix(c, jCol, jarA * invS);
    }

    float capA = (1.0 - smoothstep(-aa, aa, dCap)) * env;
    if (capA > 0.005) {
      c = mix(c, mix(vec3(0.72, 0.15, 0.14), vec3(0.92, 0.28, 0.24), smoothstep(0.17, 0.26, q.y)), capA * invS);
    }
    float dTie = sdTaperedSeg2D(q, vec2(-0.088, 0.168), vec2(0.088, 0.168), 0.018, 0.018);
    float tieA = (1.0 - smoothstep(-aa, aa, dTie)) * env;
    if (tieA > 0.005) {
      c = mix(c, vec3(0.973, 0.847, 0.408), tieA * invS);
    }
    return vec4(c, stickA);
  }
#endif
#if PAOPAO_FIXED == 6
  {
    vec2 q0 = vec2(p.x - 0.04, p.y + 0.02);
    vec2 q = vec2(q0.x * 0.966 - q0.y * 0.259, (q0.x * 0.259 + q0.y * 0.966) * 1.18);
    vec2 bd = abs(q) - vec2(0.245, 0.200);
    float dBoard = length(max(bd, 0.0)) + min(max(bd.x, bd.y), 0.0) - 0.024;
    float stickA = (1.0 - smoothstep(-aa, aa, dBoard - 0.038)) * env;
    if (stickA <= 0.01) return vec4(0.0);
    float invS = 1.0 / max(stickA, 1e-4);
    vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dBoard - 0.016)) * env * invS);

    float boardA = (1.0 - smoothstep(-aa, aa, dBoard)) * env;
    if (boardA > 0.005) {
      vec3 bCol = mix(vec3(0.74, 0.54, 0.30), vec3(0.92, 0.76, 0.48), smoothstep(-0.20, 0.20, q.y));
      float gx = abs(q.x) - 0.180, gy = abs(q.y) - 0.144;
      if (gx < 0.012 && gy < 0.012) {
        float lineX = abs(mod(q.x + 0.180, 0.090) - 0.045);
        float lineY = abs(mod(q.y + 0.144, 0.072) - 0.036);
        float dLine = min(abs(lineX - 0.045), abs(lineY - 0.036));
        float gridA = (1.0 - smoothstep(0.003, 0.011, dLine)) * (1.0 - smoothstep(0.0, 0.010, max(gx, gy)));
        bCol = mix(bCol, vec3(0.22, 0.16, 0.10), gridA * 0.72);
      }
      for (int i = 0; i < 5; i++) {
        vec2 sc = (i == 0) ? vec2(-0.090, 0.072) : (i == 1) ? vec2(0.0, 0.0) : (i == 2) ? vec2(0.090, 0.072) : (i == 3) ? vec2(0.0, -0.072) : vec2(-0.090, -0.072);
        bool isW = (i == 1 || i == 2 || i == 4);
        vec2 st = q - sc;
        float ds = length(st) - 0.042;
        float rimA = 1.0 - smoothstep(-aa, aa, ds - 0.009);
        float fillA = 1.0 - smoothstep(-aa, aa, ds);
        if (rimA > 0.005) {
          bCol = mix(bCol, uOutlineCol, rimA * 0.85);
          if (fillA > 0.005) {
            float hi = 1.0 - smoothstep(0.0, 0.022, length(st + vec2(0.012, -0.014)));
            vec3 sCol = isW
              ? mix(vec3(0.82, 0.81, 0.77), vec3(1.0, 1.0, 0.99), clamp(0.45 + hi * 0.65, 0.0, 1.0))
              : mix(vec3(0.11, 0.12, 0.14), vec3(0.58, 0.60, 0.64), hi * 0.85);
            bCol = mix(bCol, sCol, fillA);
          }
        }
      }
      c = mix(c, bCol, boardA * invS);
    }
    return vec4(c, stickA);
  }
#endif
  float dPod = smin(
    sdTaperedSeg2D(p, vec2(-0.25, -0.05), vec2(-0.01, -0.06), 0.054, 0.138),
    sdTaperedSeg2D(p, vec2(-0.01, -0.06), vec2( 0.16,  0.01), 0.138, 0.148),
    0.058
  );
  float dGreen = min(
    min(sdTaperedSeg2D(p, vec2(0.14,  0.03), vec2(0.20,  0.10), 0.044, 0.015),
        sdTaperedSeg2D(p, vec2(0.16,  0.00), vec2(0.24,  0.02), 0.050, 0.018)),
    min(sdTaperedSeg2D(p, vec2(0.15, -0.03), vec2(0.21, -0.08), 0.040, 0.015),
        sdTaperedSeg2D(p, vec2(0.21,  0.03), vec2(0.33,  0.13), 0.025, 0.016))
  );
  float dAll = min(dPod, dGreen);
  float stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.038)) * env;
  if (stickA <= 0.01) return vec4(0.0);
  float invS = 1.0 / max(stickA, 1e-4);
  vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.017)) * env * invS);
  float hi = 1.0 - smoothstep(0.0, 0.050, sdSeg2D(p, vec2(-0.08, -0.01), vec2(0.08, 0.05)));
  vec3 redCol = mix(mix(vec3(0.72, 0.12, 0.10), vec3(0.88, 0.18, 0.14), smoothstep(-0.14, 0.08, p.y)), vec3(0.98, 0.49, 0.41), hi * 0.55);
  c = mix(c, redCol, (1.0 - smoothstep(-aa, aa, dPod)) * env * invS);
  c = mix(c, uOutlineCol, (1.0 - smoothstep(-aa, aa, dGreen - 0.014)) * env * invS * 0.85);
  c = mix(c, vec3(0.23, 0.62, 0.28), (1.0 - smoothstep(-aa, aa, dGreen)) * env * invS);
  return vec4(c, stickA);
}

float sdWangGaoMeZiText(vec2 p) {
  const float s = 0.135;
  const float r = 0.095;
  float d = 1e5;

  if (abs(p.x + 0.32) < 0.19) {
    vec2 g = vec2(p.x + 0.32, p.y) / s;
    float dg = min(
      min(sdSeg2D(g, vec2(-0.90, 0.42), vec2(-0.34, 0.42)),
          sdSeg2D(g, vec2(-0.60, 0.88), vec2(-0.60, -0.82))),
      min(sdSeg2D(g, vec2(-0.60, -0.82), vec2(-0.80, -0.68)),
          sdSeg2D(g, vec2(-0.92, -0.10), vec2(-0.32, 0.16)))
    );
    dg = min(dg, min(
      sdSeg2D(g, vec2(0.34, 0.92), vec2(0.42, 0.72)),
      sdSeg2D(g, vec2(-0.14, 0.64), vec2(0.92, 0.64))
    ));
    dg = min(dg, abs(sdBox2D(g - vec2(0.39, 0.30), vec2(0.30, 0.14), 0.0)));
    dg = min(dg, min(
      min(sdSeg2D(g, vec2(-0.08, -0.06), vec2(0.86, -0.06)),
          sdSeg2D(g, vec2(-0.08, -0.06), vec2(-0.08, -0.84))),
      min(sdSeg2D(g, vec2(0.86, -0.06), vec2(0.86, -0.84)),
          sdSeg2D(g, vec2(0.86, -0.84), vec2(0.68, -0.74)))
    ));
    dg = min(dg, abs(sdBox2D(g - vec2(0.39, -0.45), vec2(0.21, 0.16), 0.0)));
    d = min(d, (dg - r) * s);
  }

  if (abs(p.x - 0.02) < 0.17) {
    vec2 g = vec2(p.x - 0.02, p.y) / s;
    float dm = min(
      min(sdSeg2D(g, vec2(0.05, 0.86), vec2(-0.52, 0.12)),
          sdSeg2D(g, vec2(0.26, 0.32), vec2(-0.54, -0.66))),
      min(sdSeg2D(g, vec2(-0.54, -0.66), vec2(0.58, -0.54)),
          sdSeg2D(g, vec2(0.34, -0.18), vec2(0.68, -0.78)))
    );
    d = min(d, (dm - r) * s);
  }

  if (abs(p.x - 0.34) < 0.17) {
    vec2 g = vec2(p.x - 0.34, p.y) / s;
    float dz = min(
      min(sdSeg2D(g, vec2(-0.56, 0.72), vec2(0.52, 0.72)),
          sdSeg2D(g, vec2(0.52, 0.72), vec2(0.02, 0.24))),
      min(min(sdSeg2D(g, vec2(0.02, 0.24), vec2(0.02, -0.78)),
              sdSeg2D(g, vec2(0.02, -0.78), vec2(-0.28, -0.62))),
          sdSeg2D(g, vec2(-0.78, -0.02), vec2(0.78, -0.02)))
    );
    d = min(d, (dz - r) * s);
  }

  return d;
}

vec4 evalFgFx(vec2 cp) {
  float aa = uInvPxPerUnit * 1.4;
  float fxPhase = uFxExtra.x;

  if (uFxVals.z > 0.05) {
#if PAOPAO_FIXED == 6
    {
      float env = uFxVals.z;
      float wob = 0.022 * sin(fxPhase * 8.5) * env;
      float sc = mix(0.86, 1.0, smoothstep(0.0, 0.22, env));
      vec2 bp = (cp - vec2(0.04 + wob * 0.5, 1.46 + uBounceY + wob)) / sc;
      if (abs(bp.x) < 0.70 && abs(bp.y) < 0.46) {
        float dBox = sdBox2D(bp, vec2(0.56, 0.22), 0.11);
        float dTail = sdTriangle2D(bp, vec2(-0.14, -0.18), vec2(0.04, -0.18), vec2(-0.09, -0.35));
        float dBub = smin(dBox, dTail, 0.020) * sc;
        float outerA = (1.0 - smoothstep(-aa, aa, dBub - 0.032)) * env;
        if (outerA > 0.01) {
          float invO = 1.0 / max(outerA, 1e-4);
          float inkA = (1.0 - smoothstep(-aa, aa, dBub - 0.015)) * env;
          float fillA = (1.0 - smoothstep(-aa, aa, dBub)) * env;
          vec3 c = mix(uStickerCol, uOutlineCol, inkA * invO);
          if (fillA > 0.005) {
            vec3 bCol = mix(vec3(0.965, 0.955, 0.925), vec3(0.996, 0.992, 0.978), smoothstep(-0.20, 0.20, bp.y));
            float dText = sdWangGaoMeZiText(bp) * sc;
            float textA = 1.0 - smoothstep(-aa * 0.85, aa * 0.85, dText);
            bCol = mix(bCol, uInkCol, textA);
            c = mix(c, bCol, fillA * invO);
          }
          return vec4(c, outerA);
        }
      }
    }
#else
    {
      vec2 p = cp - vec2(0.0, 1.24 + uBounceY);
      if (abs(p.x) < 0.64 && abs(p.y) < 0.34) {
        float env = uFxVals.z;
        vec2 er = vec2(0.43, 0.125);
        float k0 = length(p / er);
        float k1 = length(p / (er * er));
        float dRing = abs(k0 * (k0 - 1.0) / max(k1, 1e-4)) - 0.012;
        float dStars = 1e5;
        float spin = fxPhase * 5.2;
        for (int i = 0; i < 3; i++) {
          float a = spin + float(i) * (TAU / 3.0);
          vec2 sp = abs(p - vec2(er.x * cos(a), er.y * sin(a)));
          float sz = mix(0.068, 0.112, 0.5 - 0.5 * sin(a));
          float ds = min((sp.x + sp.y - sz) * 0.707, min(max(sp.x - sz * 0.28, sp.y - sz), max(sp.y - sz * 0.28, sp.x - sz)));
          dStars = min(dStars, ds);
        }
        float dAll = min(dRing, dStars);
        float outerA = (1.0 - smoothstep(-aa, aa, dAll - 0.030)) * env;
        if (outerA > 0.01) {
          float invO = 1.0 / max(outerA, 1e-4);
          vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.013)) * env * invO);
          vec3 ringCol = (PAOPAO_FIXED == 0 || PAOPAO_FIXED == 4) ? uAccentLit : ((PAOPAO_FIXED == 3) ? vec3(0.522, 0.863, 0.957) : vec3(1.0, 0.88, 0.36));
          vec3 starCol = (PAOPAO_FIXED == 0 || PAOPAO_FIXED == 4) ? vec3(0.973, 0.847, 0.416) : ((PAOPAO_FIXED == 3) ? vec3(1.0, 0.957, 0.549) : vec3(1.0, 0.88, 0.30));
          c = mix(c, ringCol, (1.0 - smoothstep(-aa, aa, dRing)) * env * invO * 0.90);
          c = mix(c, starCol, (1.0 - smoothstep(-aa, aa, dStars)) * env * invO);
          return vec4(c, outerA);
        }
      }
    }
#endif
  }

  if (uFxVals.y > 0.05) {
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      float ph = fract(fxPhase * 0.75 + fi * 0.5);
      float env = sin(ph * PI) * uFxVals.y;
      if (env <= 0.01) continue;
#if PAOPAO_FIXED == 0
      {
        vec2 hc = vec2(((i == 0) ? 0.84 : -0.78) + 0.05 * sin(ph * TAU), 1.26 + ph * 0.40);
        float hs = mix(0.160, 0.265, sin(ph * PI));
        vec2 dp = cp - hc;
        if (abs(dp.x) > hs * 1.35 + 0.05 || abs(dp.y) > hs * 1.35 + 0.05) continue;
        float dir = (i == 0) ? -1.0 : 1.0;
        float ang = ((i == 0) ? -1.0 : 1.0) * (0.04 + 0.08 * sin(ph * TAU * 1.5));
        float ca = cos(ang), sa = sin(ang);
        vec2 p = vec2((dp.x * ca + dp.y * sa) * dir, -dp.x * sa + dp.y * ca) / max(hs, 0.01);

        float dDome = (length(vec2((p.x - 0.17) / 0.56, (p.y - 0.34) / 0.43)) - 1.0) * 0.43;
        float dSnout = sdTaperedSeg2D(p, vec2(0.24, 0.28), vec2(0.58, 0.02), 0.34, 0.20);
        float dHead = smin(dDome, dSnout, 0.13);
        float dTorso = sdTaperedSeg2D(p, vec2(0.05, 0.22), vec2(0.01, -0.34), 0.39, 0.36);
        float dBack = sdTaperedSeg2D(p, vec2(-0.06, 0.18), vec2(-0.38, -0.40), 0.34, 0.20);
        float dTail = sdTaperedSeg2D(p, vec2(-0.34, -0.36), vec2(-0.76, -0.52), 0.18, 0.045);
        float dBody = smin(smin(smin(dHead, dTorso, 0.12), dBack, 0.14), dTail, 0.10);

        float dLegF1 = sdTaperedSeg2D(p, vec2( 0.30, -0.34), vec2( 0.26, -0.75), 0.100, 0.084);
        float dLegF2 = sdTaperedSeg2D(p, vec2(-0.07, -0.28), vec2(-0.07, -0.77), 0.118, 0.095);
        float dLegB1 = sdTaperedSeg2D(p, vec2(-0.35, -0.34), vec2(-0.35, -0.73), 0.108, 0.088);
        float dLegB2 = sdTaperedSeg2D(p, vec2(-0.54, -0.38), vec2(-0.55, -0.66), 0.090, 0.074);
        float dLegs = min(min(dLegF1, dLegF2), min(dLegB1, dLegB2));
        float dSil = smin(dBody, dLegs, 0.042);
        float dAll = dSil * hs;
        float outA = (1.0 - smoothstep(-aa, aa, dAll - 0.028)) * env;
        if (outA > 0.01) {
          float invO = 1.0 / max(outA, 1e-4);
          float aaN = aa / max(hs, 0.01);
          vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.013)) * env * invO);

          float bodyA = (1.0 - smoothstep(-aaN, aaN, dSil)) * env;
          if (bodyA > 0.005) {
            vec3 bCol = mix(vec3(0.07, 0.10, 0.13), vec3(0.22, 0.26, 0.31), smoothstep(-0.35, 0.65, p.y));
            float gloss = (1.0 - smoothstep(0.0, 0.24, length(vec2((p.x - 0.34) / 1.15, (p.y - 0.54) / 0.65)))) * 0.48;
            bCol = mix(bCol, vec3(0.46, 0.52, 0.58), gloss);

            float backLegA = (1.0 - smoothstep(-aaN, aaN, dLegB2)) * smoothstep(-0.40, -0.54, p.y);
            bCol = mix(bCol, vec3(0.24, 0.30, 0.36), backLegA * 0.65);

            float spineZone = smoothstep(-0.56, -0.25, p.y) * (1.0 - smoothstep(0.06, 0.32, p.x + (p.y - 0.15) * 0.68));
            float spineBlue = smoothstep(-0.22, -0.06, dSil) * (1.0 - smoothstep(-0.04, 0.02, dSil)) * spineZone;
            float spineRed = smoothstep(-0.11, -0.01, dSil) * spineZone;
            bCol = mix(bCol, vec3(0.24, 0.72, 0.90), spineBlue * 0.92);
            bCol = mix(bCol, vec3(0.86, 0.39, 0.33), spineRed * 0.85);

            float jawCurve = 0.02 - 0.26 * (p.x - 0.26) * (p.x - 0.26) - 0.22 * max(0.0, 0.14 - p.x);
            float inChest = (1.0 - smoothstep(-aaN * 1.2, aaN * 1.2, p.y - jawCurve))
              * smoothstep(-0.02 - aaN, 0.08 + aaN, p.x)
              * smoothstep(-0.60, -0.44, p.y);
            if (inChest > 0.005) {
              float jawShad = smoothstep(-0.22, 0.01, p.y);
              vec3 chCol = mix(vec3(0.95, 0.96, 0.97), vec3(0.64, 0.70, 0.75), jawShad * 0.72);
              float dSt1 = sdTaperedSeg2D(p, vec2(0.13, -0.28), vec2(0.34, -0.27), 0.018, 0.040);
              float dSt2 = sdTaperedSeg2D(p, vec2(0.14, -0.40), vec2(0.32, -0.39), 0.016, 0.036);
              float dSt3 = sdTaperedSeg2D(p, vec2(0.16, -0.51), vec2(0.26, -0.50), 0.014, 0.022);
              float dStripes = min(dSt1, min(dSt2, dSt3));
              chCol = mix(chCol, vec3(0.26, 0.68, 0.88), (1.0 - smoothstep(-aaN, aaN, dStripes)) * 0.95);
              bCol = mix(bCol, chCol, inChest);
            }

            float frontFarLegMask = (1.0 - smoothstep(-aaN, aaN, dLegF1)) * (1.0 - smoothstep(-0.36, -0.24, p.y));
            bCol = mix(bCol, vec3(0.09, 0.12, 0.16), frontFarLegMask);

            float dDrip1 = sdTaperedSeg2D(p, vec2(0.12, 0.01), vec2(0.12, -0.28), 0.042, 0.017);
            float dDrip2 = sdTaperedSeg2D(p, vec2(0.31, -0.01), vec2(0.31, -0.14), 0.030, 0.014);
            float dDrip3 = sdTaperedSeg2D(p, vec2(0.04, -0.01), vec2(0.04, -0.10), 0.022, 0.012);
            float dDrool = min(dDrip1, min(dDrip2, dDrip3));
            float belowJaw = 1.0 - smoothstep(-aaN, aaN, p.y - (jawCurve + 0.02));
            bCol = mix(bCol, vec3(0.54, 0.64, 0.72), (1.0 - smoothstep(-aaN, aaN, dDrool - 0.022)) * belowJaw * 0.65);
            bCol = mix(bCol, vec3(0.92, 0.97, 1.00), (1.0 - smoothstep(-aaN, aaN, dDrool)) * belowJaw * 0.92);

            float dJawLine = abs(p.y - jawCurve) - 0.022;
            float jawLineA = (1.0 - smoothstep(-aaN, aaN, dJawLine)) * smoothstep(-0.02, 0.07, p.x) * (1.0 - smoothstep(0.48, 0.58, p.x));
            bCol = mix(bCol, vec3(0.06, 0.08, 0.10), jawLineA * 0.85);

            float dEye0 = length(p - vec2(0.18, 0.37)) - 0.105;
            float dEye1 = length(p - vec2(0.37, 0.31)) - 0.048;
            float dEye2 = length(p - vec2(0.01, 0.41)) - 0.032;
            float dEyes = min(dEye0, min(dEye1, dEye2));
            bCol = mix(bCol, vec3(0.94, 0.56, 0.24), (1.0 - smoothstep(-0.02, 0.075, dEyes)) * 0.78);
            bCol = mix(bCol, vec3(0.98, 0.99, 1.00), 1.0 - smoothstep(-aaN, aaN, dEyes));

            float dWisp = smin(
              sdTaperedSeg2D(p, vec2(-0.16, -0.52), vec2(-0.34, -0.44), 0.085, 0.068),
              sdTaperedSeg2D(p, vec2(-0.32, -0.44), vec2(-0.46, -0.28), 0.062, 0.022),
              0.05
            );
            bCol = mix(bCol, vec3(0.54, 0.60, 0.64), (1.0 - smoothstep(-aaN, aaN, dWisp - 0.020)) * 0.62);
            bCol = mix(bCol, vec3(0.90, 0.93, 0.95), (1.0 - smoothstep(-aaN, aaN, dWisp)) * 0.92);

            c = mix(c, bCol, bodyA * invO);
          }
          return vec4(c, outA);
        }
      }
#elif PAOPAO_FIXED == 3
      {
        vec2 hc = vec2(((i == 0) ? 0.76 : -0.72) + 0.06 * sin(ph * TAU), 1.22 + ph * 0.42);
        float hs = mix(0.125, 0.208, sin(ph * PI));
        vec2 dp = cp - hc;
        if (abs(dp.x) > hs * 1.25 + 0.05 || abs(dp.y) > hs * 1.25 + 0.05) continue;
        float rot = ((i == 0) ? 1.0 : -1.0) * (ph * 1.15) + fi * 0.62;
        float ca = cos(rot), sa = sin(rot);
        vec2 p = vec2(dp.x * ca + dp.y * sa, -dp.x * sa + dp.y * ca) / max(hs, 0.01);

        float dMin = 1e5, dSec = 1e5;
        float dFil = 1e5, dDot = 1e5;
        for (int k = 0; k < 5; k++) {
          float fk = float(k);
          float ap = fk * (TAU / 5.0) + 0.5 * PI;
          float dPet = length(p - vec2(cos(ap), sin(ap)) * 0.50) - 0.47;
          if (dPet < dMin) { dSec = dMin; dMin = dPet; }
          else if (dPet < dSec) { dSec = dPet; }

          float as = (fk + 0.5) * (TAU / 5.0) + 0.5 * PI;
          vec2 sv = vec2(cos(as), sin(as));
          dFil = min(dFil, sdSeg2D(p, sv * 0.12, sv * 0.37) - 0.024);
          dDot = min(dDot, length(p - sv * 0.41) - 0.072);
        }
        float dFlower = dMin * hs;
        float outA = (1.0 - smoothstep(-aa, aa, dFlower - 0.028)) * env;
        if (outA > 0.01) {
          float invO = 1.0 / max(outA, 1e-4);
          float aaN = aa / max(hs, 0.01);
          vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dFlower - 0.013)) * env * invO);

          float flA = (1.0 - smoothstep(-aa, aa, dFlower)) * env;
          if (flA > 0.005) {
            float r = length(p);
            vec3 fCol = mix(vec3(0.82, 0.17, 0.30), vec3(0.95, 0.42, 0.55), smoothstep(0.18, 0.62, r));
            fCol = mix(fCol, vec3(1.00, 0.74, 0.80), smoothstep(0.62, 0.96, r));

            float seam = dSec - dMin;
            float creaseA = (1.0 - smoothstep(0.0, 0.11, seam)) * smoothstep(0.16, 0.34, r) * (1.0 - smoothstep(0.64, 0.84, r));
            fCol = mix(fCol, vec3(0.64, 0.11, 0.23), creaseA * 0.52);

            fCol = mix(fCol, vec3(0.66, 0.11, 0.22), (1.0 - smoothstep(-aaN, aaN, r - 0.23)) * 0.55);
            fCol = mix(fCol, vec3(0.99, 0.86, 0.46), (1.0 - smoothstep(-aaN, aaN, dFil)) * 0.92);
            fCol = mix(fCol, vec3(0.94, 0.66, 0.15), 1.0 - smoothstep(-aaN, aaN, r - 0.155));
            fCol = mix(fCol, vec3(0.76, 0.46, 0.08), (1.0 - smoothstep(-aaN, aaN, dDot - 0.024)) * 0.75);
            fCol = mix(fCol, vec3(1.00, 0.95, 0.56), 1.0 - smoothstep(-aaN, aaN, dDot));

            c = mix(c, fCol, flA * invO);
          }
          return vec4(c, outA);
        }
      }
#elif PAOPAO_FIXED == 2 || PAOPAO_FIXED == 5
      {
        vec2 hc = vec2(((i == 0) ? 0.66 : -0.62) + 0.08 * sin(ph * TAU), 1.14 + ph * 0.46);
        float hs = mix(0.078, 0.132, sin(ph * PI));
        vec2 p = (cp - hc) / max(hs, 0.01);
        float dFlame = smin(length(vec2(p.x, p.y + 0.15)) - 0.72, sdTriangle2D(p, vec2(-0.62, 0.05), vec2(0.62, 0.05), vec2(0.06, 1.18)), 0.25) * hs;
        float dCore = (length(vec2(p.x / 0.42, (p.y + 0.22) / 0.55)) - 1.0) * hs * 0.45;
        float outA = (1.0 - smoothstep(-aa, aa, dFlame - 0.028)) * env;
        if (outA > 0.01) {
          float invO = 1.0 / max(outA, 1e-4);
          vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dFlame - 0.013)) * env * invO);
          c = mix(c, vec3(0.88, 0.23, 0.15), (1.0 - smoothstep(-aa, aa, dFlame)) * env * invO);
          c = mix(c, vec3(0.99, 0.88, 0.41), (1.0 - smoothstep(-aa, aa, dCore)) * env * invO);
          return vec4(c, outA);
        }
      }
#elif PAOPAO_FIXED == 4
      {
        vec2 hc = vec2(((i == 0) ? 0.72 : -0.68) + 0.07 * sin(ph * TAU), 1.20 + ph * 0.42);
        float hs = mix(0.115, 0.185, sin(ph * PI));
        vec2 dp = cp - hc;
        if (abs(dp.x) > hs * 1.25 + 0.05 || abs(dp.y) > hs * 1.25 + 0.05) continue;
        float rot = ((i == 0) ? -0.25 : 0.25) + 0.22 * sin(ph * TAU);
        float ca = cos(rot), sa = sin(rot);
        vec2 p = vec2(dp.x * ca + dp.y * sa, -dp.x * sa + dp.y * ca) / max(hs, 0.01);
        float dMoon = max(length(p) - 0.74, -(length(p - vec2(0.34, 0.22)) - 0.62));
        vec2 sp = abs(p - vec2(0.36, 0.22));
        float sz = 0.28;
        float dStar = min((sp.x + sp.y - sz) * 0.707, min(max(sp.x - sz * 0.26, sp.y - sz), max(sp.y - sz * 0.26, sp.x - sz)));
        float dAll = min(dMoon, dStar) * hs;
        float outA = (1.0 - smoothstep(-aa, aa, dAll - 0.028)) * env;
        if (outA > 0.01) {
          float invO = 1.0 / max(outA, 1e-4);
          vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.013)) * env * invO);
          float moonA = (1.0 - smoothstep(-aa, aa, dMoon * hs)) * env;
          if (moonA > 0.005) {
            c = mix(c, mix(uAccentBase, vec3(0.973, 0.847, 0.408), smoothstep(-0.65, 0.65, p.y)), moonA * invO);
          }
          float starA = (1.0 - smoothstep(-aa, aa, dStar * hs)) * env;
          if (starA > 0.005) {
            c = mix(c, vec3(1.0, 0.94, 0.56), starA * invO);
          }
          return vec4(c, outA);
        }
      }
#elif PAOPAO_FIXED == 6
      {
        vec2 hc = vec2(((i == 0) ? 0.80 : -0.72) + 0.06 * sin(ph * TAU), 1.24 + ph * 0.42);
        float hs = mix(0.110, 0.175, sin(ph * PI));
        vec2 dp = cp - hc;
        if (abs(dp.x) > hs * 1.25 + 0.05 || abs(dp.y) > hs * 1.25 + 0.05) continue;
        vec2 p = dp / max(hs, 0.01);
        float dStone = (length(vec2(p.x / 0.78, p.y / 0.68)) - 1.0) * 0.68;
        vec2 sp = abs(p - vec2((i == 0) ? 0.56 : -0.56, 0.52));
        float sz = 0.28;
        float dStar = min((sp.x + sp.y - sz) * 0.707, min(max(sp.x - sz * 0.26, sp.y - sz), max(sp.y - sz * 0.26, sp.x - sz)));
        float dAll = min(dStone, dStar) * hs;
        float outA = (1.0 - smoothstep(-aa, aa, dAll - 0.028)) * env;
        if (outA > 0.01) {
          float invO = 1.0 / max(outA, 1e-4);
          vec3 c = mix(uStickerCol, uOutlineCol, (1.0 - smoothstep(-aa, aa, dAll - 0.013)) * env * invO);
          float stoneA = (1.0 - smoothstep(-aa, aa, dStone * hs)) * env;
          if (stoneA > 0.005) {
            float hi = 1.0 - smoothstep(0.0, 0.48, length(p + vec2(0.24, -0.24)));
            vec3 sCol = (i == 0)
              ? mix(vec3(0.11, 0.12, 0.14), vec3(0.58, 0.60, 0.64), hi * 0.88)
              : mix(vec3(0.82, 0.80, 0.76), vec3(1.0, 1.0, 0.99), clamp(0.45 + hi * 0.65, 0.0, 1.0));
            c = mix(c, sCol, stoneA * invO);
          }
          float starA = (1.0 - smoothstep(-aa, aa, dStar * hs)) * env;
          if (starA > 0.005) {
            c = mix(c, vec3(0.898, 0.710, 0.369), starA * invO);
          }
          return vec4(c, outA);
        }
      }
#else
      {
        vec2 hc = vec2(((i == 0) ? 0.66 : -0.62) + 0.08 * sin(ph * TAU), 1.14 + ph * 0.46);
        float hs = mix(0.06, 0.11, sin(ph * PI));
        vec2 p = vec2(abs(cp.x - hc.x), cp.y - hc.y) / max(hs, 0.01);
        float dHeart;
        if (p.y + p.x > 1.0) dHeart = length(p - vec2(0.25, 0.75)) - 0.353;
        else {
          float m = 0.5 * max(p.x + p.y, 0.0);
          dHeart = min(length(p - vec2(0.0, 1.0)), length(p - vec2(m, m))) * (p.x - p.y > 0.0 ? 1.0 : -1.0);
        }
        dHeart *= hs;
        float outA = (1.0 - smoothstep(-aa, aa, dHeart - 0.025)) * env;
        if (outA > 0.01) {
          return vec4(mix(uStickerCol, vec3(0.94, 0.48, 0.55), (1.0 - smoothstep(-aa, aa, dHeart)) * env / max(outA, 1e-4)), outA);
        }
      }
#endif
    }
  }

  if (uFxVals.x > 0.05) {
    for (int i = 0; i < 2; i++) {
      float ph = fract(fxPhase * 0.42 + float(i) * 0.5);
      float s = mix(0.060, 0.115, ph);
      vec2 zp = cp - vec2(-0.34 - ph * 0.30 + 0.05 * sin(ph * TAU), 1.12 + ph * 0.46);
      float dz = min(sdSeg2D(zp, vec2(-s, s), vec2(s, s)), min(sdSeg2D(zp, vec2(s, s), vec2(-s, -s)), sdSeg2D(zp, vec2(-s, -s), vec2(s, -s)))) - s * 0.24;
      float env = sin(ph * PI) * uFxVals.x;
      float outA = (1.0 - smoothstep(-aa, aa, dz - 0.026)) * env;
      if (outA > 0.01) {
        vec3 zCol = (PAOPAO_FIXED == 0) ? vec3(0.10, 0.58, 0.66) : ((PAOPAO_FIXED == 2 || PAOPAO_FIXED == 5) ? vec3(0.78, 0.23, 0.18) : ((PAOPAO_FIXED == 3) ? vec3(0.38, 0.54, 0.84) : ((PAOPAO_FIXED == 4) ? vec3(0.36, 0.65, 0.92) : ((PAOPAO_FIXED == 6) ? vec3(0.80, 0.58, 0.23) : vec3(0.23, 0.33, 0.72)))));
        return vec4(mix(uStickerCol, zCol, (1.0 - smoothstep(-aa, aa, dz)) * env / max(outA, 1e-4)), outA);
      }
    }
  }

  if (uFxVals.w > 0.05) {
    vec2 sp = abs(cp - vec2(0.50, 1.04 + uBounceY));
    float sz = 0.14 * uFxVals.w;
    float d = min((sp.x + sp.y - sz) * 0.707, min(max(sp.x - sz * 0.28, sp.y - sz), max(sp.y - sz * 0.28, sp.x - sz)));
    float outA = (1.0 - smoothstep(-aa, aa, d - 0.025)) * uFxVals.w;
    if (outA > 0.01) {
      vec3 spCol = (PAOPAO_FIXED == 0) ? uAccentLit : ((PAOPAO_FIXED == 2 || PAOPAO_FIXED == 5) ? vec3(0.99, 0.88, 0.41) : ((PAOPAO_FIXED == 3) ? vec3(1.000, 0.957, 0.549) : ((PAOPAO_FIXED == 4) ? vec3(0.973, 0.847, 0.408) : ((PAOPAO_FIXED == 6) ? vec3(0.898, 0.710, 0.369) : vec3(0.969, 0.902, 0.408)))));
      return vec4(mix(uStickerCol, spCol, (1.0 - smoothstep(-aa, aa, d)) * uFxVals.w / max(outA, 1e-4)), outA);
    }
  }

  if (uFxExtra.y > 0.05) {
    vec2 sp = cp - vec2(0.0, 1.28 + uBounceY);
    if (length(sp) < 0.28) {
      float bestA = 0.0;
      vec3 bestCol = vec3(1.0);
      for (int k = 0; k < 8; k++) {
        float fk = float(k);
        float a = (fk / 8.0) * TAU;
        float dSpoke = sdSeg2D(sp, vec2(cos(a), sin(a)) * 0.075, vec2(cos(a), sin(a)) * 0.165) - 0.022;
        float sa = (1.0 - smoothstep(-aa, aa, dSpoke)) * uFxExtra.y;
        if (sa > bestA) {
          bestA = sa;
          float ph = fract((fk / 8.0) - uFxExtra.z + 2.0);
          float bright = 0.25 + 0.75 * pow(1.0 - ph, 1.5);
          bestCol = (PAOPAO_FIXED == 0) ? mix(vec3(0.2, 0.25, 0.28), uAccentLit, bright) : vec3(bright);
        }
      }
      if (bestA > 0.01) return vec4(bestCol, bestA);
    }
  }

  return vec4(0.0);
}

void blendOver(inout vec3 r, inout float a, vec3 col, float alpha) {
  if (alpha <= 0.001) return;
  float na = alpha + a * (1.0 - alpha);
  if (na > 1e-5) {
    r = (col * alpha + r * a * (1.0 - alpha)) / na;
    a = na;
  }
}

void main() {

  vec2 px = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  vec2 cp = vec2((px.x - uCenter.x) * uInvPxPerUnit, (uCenter.y - px.y) * uInvPxPerUnit);

  vec3 col = vec3(0.0);
  float alpha = 0.0;

  if (uGroundShadow > 0.5) {
    float w = 1.0 + cp.y * uShadowPlane.y;
    float z = -cp.y * uShadowPlane.x;
    vec2 ground = vec2(cp.x * uShadowPlane.z - z * uShadowPlane.w,
                       cp.x * uShadowPlane.w + z * uShadowPlane.z) / max(w, 0.0001);
    ground.y += uShadowShape.z;
    float r = length(ground * uShadowShape.xy);
    float sa = w > 0.0 ? (1.0 - smoothstep(0.35, 1.05, r)) * uShadowShape.w : 0.0;
    blendOver(col, alpha, vec3(0.05, 0.06, 0.08), sa);
  }

  if (uEnableFx > 0.5) {
    vec4 tr = evalTrail(cp);
    blendOver(col, alpha, tr.rgb, tr.a);
    vec4 pil = evalPillowBg(cp);
    blendOver(col, alpha, pil.rgb, pil.a);
  }

  vec3 roCam = vec3(0.0, 0.0, uCamDist);
  vec3 rdCam = normalize(vec3(cp, -uCamDist));
  vec3 allOc = roCam - uAllSph.xyz;
  float allB = dot(allOc, rdCam);
  float allC = dot(allOc, allOc) - uAllSph.w * uAllSph.w;
  if (allB * allB - allC > 0.0) {
    float tNear = 1e6, tFar = 0.0;
    for (int i = 0; i < 7; i++) {
      vec3 oc = roCam - uPartSph[i].xyz;
      float pr = uPartSph[i].w + 0.04;
      float pb = dot(oc, rdCam);
      float disc = pb * pb - (dot(oc, oc) - pr * pr);
      if (disc > 0.0) {
        float hc = sqrt(disc);
        tNear = min(tNear, max(0.2, -pb - hc));
        tFar = max(tFar, -pb + hc);
      }
    }

    if (tFar > tNear) {
      vec3 rdLoc = uCamToLocal * rdCam;
      vec3 dQ = vec3(rdLoc.x * uScaleInv.x, rdLoc.y * uScaleInv.y, rdLoc.z * uScaleInv.x);
      float stepK = 0.92 / (uScaleInv.z * max(length(dQ), 1e-4));
      float t = tNear, minD = 1e6, tMin = tNear;
      bool hit = false;
      for (int s = 0; s < 52; s++) {
        float d = evalScene(uCamOriginQ + dQ * t);
        if (d < minD) { minD = d; tMin = t; }
        if (d < 0.0028) { hit = true; break; }
        t += max(d * stepK, 0.006);
        if (t > tFar) break;
      }
      if (!hit && minD < uReachWorld * 1.25) {
        float stepR = max(minD * 0.70, 0.012);
        for (int r = 0; r < 2; r++) {
          float tL = max(tMin - stepR, tNear);
          float tR = min(tMin + stepR, tFar);
          float dL = evalScene(uCamOriginQ + dQ * tL);
          if (dL < minD) { minD = dL; tMin = tL; }
          float dR = evalScene(uCamOriginQ + dQ * tR);
          if (dR < minD) { minD = dR; tMin = tR; }
          stepR *= 0.45;
        }
        if (minD < 0.0028) { hit = true; t = tMin; }
      }

      if (hit) {
        vec3 pLoc = uCamOriginLocal + rdLoc * t;
        vec3 q = vec3(pLoc.x * uScaleInv.x, pLoc.y * uScaleInv.y, pLoc.z * uScaleInv.x);

        float d0 = evalBody(q) * uScaleInv.z;
        float d1 = evalHorns(q) * uScaleInv.z;
        float d2 = evalBead(q) * uScaleInv.z;
        float d3 = evalSpikes(q) * uScaleInv.z;
        float d4 = evalFeet(q) * uScaleInv.z;
        float d5 = evalTail(q) * uScaleInv.z;
        float d6c = evalCord(q) * uScaleInv.z;
        float d6t = evalTag(q) * uScaleInv.z;

        float bestD = d0; int bestMat = 1; int bestPart = 0;
        float secD = 1e6; int secMat = 0;

        float ds[7];
        int ms[7];
        int ps[7];
        ds[0] = d1; ms[0] = 2; ps[0] = 1;
        ds[1] = d2; ms[1] = 3; ps[1] = 2;
        ds[2] = d3; ms[2] = 4; ps[2] = 3;
        ds[3] = d4; ms[3] = 5; ps[3] = 4;
        ds[4] = d5; ms[4] = 6; ps[4] = 5;
        ds[5] = d6c; ms[5] = 7; ps[5] = 6;
        ds[6] = d6t; ms[6] = 8; ps[6] = 6;
        for (int i = 0; i < 7; i++) {
          float di = ds[i];
          int mi = ms[i];
          if (di < bestD) {
            secD = bestD; secMat = bestMat;
            bestD = di; bestMat = mi; bestPart = ps[i];
          } else if (di < secD && mi != bestMat) {
            secD = di; secMat = mi;
          }
        }

        vec3 nLoc = calcNormal(pLoc, bestPart, bestD);
        vec3 nCam = normalize(uLocalToCam * nLoc);
        float seamDist = max(0.0, secD - bestD);
        float ao = 1.0;
        if (seamDist < 0.22 && secMat != 0) {
          vec3 pAo = pLoc + nLoc * 0.065;
          float aoD = evalScene(vec3(pAo.x * uScaleInv.x, pAo.y * uScaleInv.y, pAo.z * uScaleInv.x));
          ao = clamp(0.50 + 0.50 * clamp(aoD / 0.065, 0.0, 1.0), 0.54, 1.0);
        }

        float aux = 0.0;
        if (bestMat == 2) aux = evalHornGradT(q);
        else if (bestMat == 6) aux = evalTailSwirl(q);
        else if (bestMat == 8) aux = evalTagEdge(q);

        float aaDepth = uInvPxPerUnit * (-rdCam.z * t / uCamDist);
        vec3 hitCol = shadeHit(pLoc, nLoc, nCam, rdCam, rdLoc, bestMat, secMat, seamDist, secD, ao, aux, aaDepth);
        blendOver(col, alpha, hitCol, 1.0);
      } else {
        float mdPx = minD * uPxPerUnit * (uCamDist / max(-rdCam.z * tMin, 0.5));
        float stickEdge = uInkPx + uStickerPx;
        if (mdPx < stickEdge + 1.0) {
          if (uStickerBorder > 0.5) {
            float stickA = 1.0 - smoothstep(stickEdge - 0.65, stickEdge + 0.65, mdPx);
            float inkA = (uOutlineScale > 0.05) ? (1.0 - smoothstep(uInkPx - 0.65, uInkPx + 0.65, mdPx)) : 0.0;
            if (stickA > 0.005) {
              blendOver(col, alpha, mix(uStickerCol, uOutlineCol, inkA / max(stickA, 1e-4)), stickA);
            }
          } else if (uOutlineScale > 0.05) {
            float inkA = 1.0 - smoothstep(uInkPx - 0.65, uInkPx + 0.65, mdPx);
            if (inkA > 0.005) blendOver(col, alpha, uOutlineCol, inkA);
          }
        }
      }
    }
  }

  if (uEnableFx > 0.5) {
    vec4 fg = evalFgFx(cp);
    blendOver(col, alpha, fg.rgb, fg.a);
  }

  float finalA = alpha * uMasterAlpha;
  if (uBgOpaque > 0.5) {
    vec3 outC = mix(uBgColor, col, finalA);
    gl_FragColor = vec4(outC, 1.0);
  } else {

    gl_FragColor = vec4(col * finalA, finalA);
  }
}
`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}

function writeMat3(out, m) {
  out[0] = m[0][0]; out[1] = m[0][1]; out[2] = m[0][2];
  out[3] = m[1][0]; out[4] = m[1][1]; out[5] = m[1][2];
  out[6] = m[2][0]; out[7] = m[2][1]; out[8] = m[2][2];
  return out;
}

function writeCapsA(out, caps, count) {
  out.fill(0);
  for (let i = 0; i < count; i++) {
    const c = caps[i];
    if (!c) continue;
    out[i * 4] = c.a[0]; out[i * 4 + 1] = c.a[1]; out[i * 4 + 2] = c.a[2]; out[i * 4 + 3] = c.ra;
  }
  return out;
}

function writeCapsB(out, caps, count) {
  out.fill(0);
  for (let i = 0; i < count; i++) {
    const c = caps[i];
    if (!c) continue;
    out[i * 4] = c.b[0]; out[i * 4 + 1] = c.b[1]; out[i * 4 + 2] = c.b[2]; out[i * 4 + 3] = c.rb;
  }
  return out;
}

export class PaopaoWebGLRenderer {
  constructor(target = null) {
    this.canvas = null;
    this.gl = null;
    this.programs = new Map();
    this.target = target;
    this.available = false;

    this._m3 = new Float32Array(9);
    this._cap3A = new Float32Array(12);
    this._cap3B = new Float32Array(12);
    this._cap4A = new Float32Array(16);
    this._cap4B = new Float32Array(16);
    this._fc = new Float32Array(12);
    this._fr = new Float32Array(12);
    this._sp01 = new Float32Array(16);
    this._sp2b = new Float32Array(16);
    this._spM = new Float32Array(12);
    this._psph = new Float32Array(28);
    this._init();
  }

  _init(restoredCanvas = null) {
    if (this.disposed || (!this.target && typeof document === 'undefined')) return;
    try {
      const canvas = restoredCanvas || this.target || document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const gl = canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: !this.target,
      });
      if (!gl) return;
      if (globalThis.window?.__TAURI__ && !supportsDesktopShader(gl)
          && (/Windows/i.test(globalThis.navigator?.userAgent) || gl.getExtension('WEBGL_debug_renderer_info'))) {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return;
      }
      if (!restoredCanvas) {
        canvas.addEventListener('webglcontextlost', event => {
          event.preventDefault(); // Allow WebView2 to restore the context.
          this.programs.clear();
          this.available = false;
        });
        // All programs, buffers and uniform locations are invalid after a reset.
        canvas.addEventListener('webglcontextrestored', () => this._init(canvas));
      }

      this.parallel = gl.getExtension('KHR_parallel_shader_compile');
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.canvas = canvas;
      this.gl = gl;
      this.available = true;
    } catch (err) {
      console.warn('[PaopaoWebGLRenderer] falling back to CPU SDF:', err);
      this.available = false;
    }
  }

  dispose() {
    this.disposed = true;
    this.available = false;
    this.programs.clear();
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }

  isPending(index) {
    const entry = this.programs.get(index);
    return !!entry && !entry.u;
  }

  programFor(index) {
    if (!this.available) return null;
    const gl = this.gl;
    let entry = this.programs.get(index);
    if (entry?.u || entry === null) return entry;
    try {
      if (!entry) {
        const prog = gl.createProgram();
        entry = { prog };
        this.programs.set(index, entry);
        const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
        const fs = compileShader(gl, gl.FRAGMENT_SHADER, `#define PAOPAO_FIXED ${index}\n${FRAG_SRC}`);
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.bindAttribLocation(prog, 0, 'aPos');
        gl.linkProgram(prog);
      }
      const { prog } = entry;
      if (this.parallel && !gl.getProgramParameter(prog, this.parallel.COMPLETION_STATUS_KHR)) return null;
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      const names = [
        'uResolution', 'uCenter', 'uPxPerUnit', 'uInvPxPerUnit', 'uExpr', 'uEyeOpen', 'uLook',
        'uBlush', 'uBounceY', 'uLongAmt', 'uSpineBend', 'uMasterAlpha', 'uOutlineScale', 'uStickerBorder',
        'uGroundShadow', 'uShadowPlane', 'uShadowShape', 'uEnableFx', 'uLit', 'uInkPx', 'uStickerPx', 'uReachWorld',
        'uLocalToCam', 'uCamToLocal', 'uCamDist', 'uCamOriginLocal', 'uCamOriginQ',
        'uRootOffsetCam', 'uRayDirLocal', 'uLightDirLocal',
        'uScaleInv', 'uStepScale', 'uWaistRot', 'uHeadRad', 'uPHead', 'uBodyA', 'uBodyB',
        'uHornLA', 'uHornLB', 'uHornRA', 'uHornRB', 'uHornForkK',
        'uRightBeadBasis', 'uRightBeadCenter', 'uLeftCordBasis', 'uLeftCordCenter',
        'uLeftTagBasis', 'uLeftTagAnchor', 'uBeadCenter', 'uKnotA', 'uKnotB',
        'uLinkCordA', 'uLinkCordB', 'uFootC', 'uFootR', 'uTailAnchor', 'uTailBasis',
        'uTailA', 'uTailB', 'uNumSpikes', 'uSpikeP01', 'uSpikeP2B', 'uSpikeMeta',
        'uPartSph', 'uAllSph', 'uTrailInfo', 'uTrailAxes', 'uFxVals', 'uFxExtra', 'uPillow',
        'uBodyBase', 'uBodyLit', 'uBodyShad', 'uAccentBase', 'uAccentLit', 'uAccentShad',
        'uAccentSwirl', 'uEyeColTop', 'uEyeColBot', 'uBrowFill', 'uBrowEdge',
        'uOutlineCol', 'uInkCol', 'uStickerCol', 'uUseCustomBody', 'uUseCustomAccent',
        'uUseCustomEye', 'uBgOpaque', 'uBgColor',
      ];
      entry.u = {};
      for (const n of names) entry.u[n] = gl.getUniformLocation(prog, n);
      return entry;
    } catch (error) {
      if (entry?.prog) gl.deleteProgram(entry.prog);
      this.programs.set(index, null);
      console.warn('Paopao shader failed', index, error);
      return null;
    }
  }

  renderToCanvas(pose, opts) {
    if (!this.available) return null;
    const f = preparePaopaoFrame(pose, opts);
    const gl = this.gl;
    const entry = this.programFor(f.paopaoIdx);
    if (!entry) return null;
    const { u, prog } = entry;
    if (this.canvas.width !== f.width || this.canvas.height !== f.height) {
      this.canvas.width = f.width;
      this.canvas.height = f.height;
    }
    gl.viewport(0, 0, f.width, f.height);
    gl.useProgram(prog);

    gl.uniform2f(u.uResolution, f.width, f.height);
    gl.uniform2f(u.uCenter, f.centerX, f.centerY);
    gl.uniform1f(u.uPxPerUnit, f.pxPerUnit);
    gl.uniform1f(u.uInvPxPerUnit, f.invPxPerUnit);
    gl.uniform1i(u.uExpr, f.pose.expr | 0);
    gl.uniform1f(u.uEyeOpen, f.pose.eyeOpen);
    gl.uniform2f(u.uLook, f.pose.lookX || 0, f.pose.lookY || 0);
    gl.uniform1f(u.uBlush, f.pose.blush);
    gl.uniform1f(u.uBounceY, f.pose.bounceY);
    gl.uniform1f(u.uLongAmt, f.longAmt);
    if (f.isLongNian) gl.uniform1f(u.uSpineBend, f.spineBend);
    gl.uniform1f(u.uMasterAlpha, f.masterAlpha);
    gl.uniform1f(u.uOutlineScale, f.outlineScale);
    gl.uniform1f(u.uStickerBorder, f.stickerBorder ? 1.0 : 0.0);
    gl.uniform4fv(u.uShadowPlane, f.shadowPlane);
    gl.uniform4fv(u.uShadowShape, f.shadowShape);
    gl.uniform1f(u.uGroundShadow, f.groundShadow ? 1.0 : 0.0);
    gl.uniform1f(u.uEnableFx, f.enableFx ? 1.0 : 0.0);
    gl.uniform1f(u.uLit, f.lit ? 1.0 : 0.0);
    gl.uniform1f(u.uInkPx, f.inkPx);
    gl.uniform1f(u.uStickerPx, f.stickerPx);
    gl.uniform1f(u.uReachWorld, f.reachWorld);

    gl.uniformMatrix3fv(u.uLocalToCam, false, writeMat3(this._m3, f.localToCam));
    gl.uniformMatrix3fv(u.uCamToLocal, false, writeMat3(this._m3, f.camToLocal));
    gl.uniform1f(u.uCamDist, f.camDist);
    gl.uniform3fv(u.uCamOriginLocal, f.camOriginLocal);
    gl.uniform3fv(u.uCamOriginQ, f.camOriginQ);
    gl.uniform3fv(u.uRootOffsetCam, f.rootOffsetCam);
    gl.uniform3fv(u.uRayDirLocal, f.rayDirLocal);
    gl.uniform3fv(u.uLightDirLocal, f.lightDirLocal);
    gl.uniform3f(u.uScaleInv, f.invStXZ, f.invSqY, f.scaleComp);
    gl.uniform1f(u.uStepScale, f.stepScale);
    gl.uniform2f(u.uWaistRot, f.waistCos, f.waistSin);

    gl.uniform3fv(u.uHeadRad, f.headRad);
    gl.uniform3fv(u.uPHead, f.pHead);
    gl.uniform4fv(u.uBodyA, writeCapsA(this._cap3A, f.bodyCap, 3));
    gl.uniform4fv(u.uBodyB, writeCapsB(this._cap3B, f.bodyCap, 3));
    gl.uniform4fv(u.uHornLA, writeCapsA(this._cap3A, f.hornCapsL, 3));
    gl.uniform4fv(u.uHornLB, writeCapsB(this._cap3B, f.hornCapsL, 3));
    gl.uniform4fv(u.uHornRA, writeCapsA(this._cap3A, f.hornCapsR, 3));
    gl.uniform4fv(u.uHornRB, writeCapsB(this._cap3B, f.hornCapsR, 3));
    gl.uniform1f(u.uHornForkK, f.hornForkK);

    gl.uniformMatrix3fv(u.uRightBeadBasis, false, writeMat3(this._m3, f.rightBeadBasis));
    gl.uniform3fv(u.uRightBeadCenter, f.rightBeadCenter);
    gl.uniformMatrix3fv(u.uLeftCordBasis, false, writeMat3(this._m3, f.leftCordBasis));
    gl.uniform3fv(u.uLeftCordCenter, f.leftCordCenter);
    gl.uniformMatrix3fv(u.uLeftTagBasis, false, writeMat3(this._m3, f.leftTagBasis));
    gl.uniform3fv(u.uLeftTagAnchor, f.leftTagAnchor);
    gl.uniform3fv(u.uBeadCenter, f.beadCenter);
    gl.uniform4f(u.uKnotA, f.knotCap.a[0], f.knotCap.a[1], f.knotCap.a[2], f.knotCap.ra);
    gl.uniform4f(u.uKnotB, f.knotCap.b[0], f.knotCap.b[1], f.knotCap.b[2], f.knotCap.rb);
    gl.uniform4f(u.uLinkCordA, f.linkCordCap.a[0], f.linkCordCap.a[1], f.linkCordCap.a[2], f.linkCordCap.ra);
    gl.uniform4f(u.uLinkCordB, f.linkCordCap.b[0], f.linkCordCap.b[1], f.linkCordCap.b[2], f.linkCordCap.rb);

    const fc = this._fc, fr = this._fr;
    for (let i = 0; i < 4; i++) {
      fc.set(f.footC[i], i * 3);
      fr.set(f.footR[i], i * 3);
    }
    gl.uniform3fv(u.uFootC, fc);
    gl.uniform3fv(u.uFootR, fr);

    gl.uniform3fv(u.uTailAnchor, f.tailAnchor);
    gl.uniformMatrix3fv(u.uTailBasis, false, writeMat3(this._m3, f.tailBasis));
    const tailCaps = [f.tailCap[0], f.tailCap[1], f.tailCap[2], f.twinTailFlame];
    gl.uniform4fv(u.uTailA, writeCapsA(this._cap4A, tailCaps, 4));
    gl.uniform4fv(u.uTailB, writeCapsB(this._cap4B, tailCaps, 4));

    gl.uniform1i(u.uNumSpikes, f.numSpikes);
    const sp01 = this._sp01, sp2b = this._sp2b, spM = this._spM;
    sp01.fill(0); sp2b.fill(0); spM.fill(0);
    for (let i = 0; i < f.numSpikes; i++) {
      const s = f.spikes[i];
      sp01[i * 4] = s.P[0][0]; sp01[i * 4 + 1] = s.P[0][1];
      sp01[i * 4 + 2] = s.P[1][0]; sp01[i * 4 + 3] = s.P[1][1];
      sp2b[i * 4] = s.P[2][0]; sp2b[i * 4 + 1] = s.P[2][1];
      sp2b[i * 4 + 2] = s.baseHalf; sp2b[i * 4 + 3] = s.dHalf;
      spM[i * 3] = s.baseY; spM[i * 3 + 1] = s.invH; spM[i * 3 + 2] = s.bevel;
    }
    gl.uniform4fv(u.uSpikeP01, sp01);
    gl.uniform4fv(u.uSpikeP2B, sp2b);
    gl.uniform3fv(u.uSpikeMeta, spM);

    const psph = this._psph;
    for (let i = 0; i < 7; i++) {
      psph[i * 4] = f.partSphCam[i][0];
      psph[i * 4 + 1] = f.partSphCam[i][1];
      psph[i * 4 + 2] = f.partSphCam[i][2];
      psph[i * 4 + 3] = f.partPadRad[i];
    }
    gl.uniform4fv(u.uPartSph, psph);
    gl.uniform4f(u.uAllSph, f.allSphereCam[0], f.allSphereCam[1], f.allSphereCam[2], f.allSphereRad + f.outlinePadWorld * 1.25 + 3.0 * f.invPxPerUnit);

    gl.uniform4f(u.uTrailInfo, f.trailAnchor[0], f.trailAnchor[1], f.trailLenScale, f.trailVis);
    gl.uniform4f(u.uTrailAxes, f.trailDir[0], f.trailDir[1], f.trailPerp[0], f.trailPerp[1]);
    gl.uniform4f(u.uFxVals, f.pose.fxZzz || 0, f.pose.fxHearts || 0, f.pose.fxShock || 0, f.pose.fxSpark || 0);
    gl.uniform3f(u.uFxExtra, f.pose.fxPhase || 0, f.pose.spinnerAlpha || 0, f.pose.spinnerPhase || 0);
    gl.uniform3f(u.uPillow, f.pillowCx, f.pillowCy, f.pillowDir);

    const pal = f.paopao.palette;
    const bBase = f.customCoat ? f.customCoat.base : pal.bodyBase;
    const bLit  = f.customCoat ? f.customCoat.lit  : pal.bodyLit;
    const bShad = f.customCoat ? f.customCoat.shad : pal.bodyShad;
    let aBase, aLit, aShad, aSwirl;
    if (f.customAccent) {
      aBase = f.customAccent.base; aLit = f.customAccent.lit; aShad = f.customAccent.shad; aSwirl = f.customAccent.shad;
    } else if (f.isDusk || f.isLing) {
      aBase = pal.accentBase; aLit = pal.accentLit; aShad = pal.accentShad; aSwirl = pal.accentSwirl;
    } else if (f.isNian || f.isLongNian) {
      aBase = pal.redBase; aLit = pal.redLit; aShad = pal.redShad; aSwirl = pal.tailSwirl;
    } else if (f.isSi) {
      aBase = pal.greenBase; aLit = pal.greenLit; aShad = pal.greenShad; aSwirl = pal.tailSwirl;
    } else if (f.isWang) {
      aBase = pal.spikeBase; aLit = pal.spikeLit; aShad = pal.spikeShad; aSwirl = pal.tailSwirl;
    } else {
      aBase = pal.hornBlue; aLit = pal.hornBLit; aShad = pal.hornBShad; aSwirl = pal.tailSwirl;
    }

    const eyeTop = f.customEye || pal.eyeTop || pal.eyeFill;
    const eyeBot = f.customEye || pal.eyeBot || pal.eyeFill;
    const browF = ((f.isDusk || f.isSi || f.isLing) && f.customAccent) ? f.customAccent.base : pal.browFill;
    const browE = ((f.isDusk || f.isSi || f.isLing) && f.customAccent) ? f.customAccent.shad : pal.browEdge;

    gl.uniform3fv(u.uBodyBase, bBase);
    gl.uniform3fv(u.uBodyLit, bLit);
    gl.uniform3fv(u.uBodyShad, bShad);
    gl.uniform3fv(u.uAccentBase, aBase);
    gl.uniform3fv(u.uAccentLit, aLit);
    gl.uniform3fv(u.uAccentShad, aShad);
    gl.uniform3fv(u.uAccentSwirl, aSwirl);
    gl.uniform3fv(u.uEyeColTop, eyeTop);
    gl.uniform3fv(u.uEyeColBot, eyeBot);
    gl.uniform3fv(u.uBrowFill, browF);
    gl.uniform3fv(u.uBrowEdge, browE);
    gl.uniform3fv(u.uOutlineCol, pal.outline);
    gl.uniform3fv(u.uInkCol, pal.inkDark);
    gl.uniform3fv(u.uStickerCol, pal.sticker);
    gl.uniform1f(u.uUseCustomBody, f.customCoat ? 1.0 : 0.0);
    gl.uniform1f(u.uUseCustomAccent, f.customAccent ? 1.0 : 0.0);
    gl.uniform1f(u.uUseCustomEye, f.customEye ? 1.0 : 0.0);
    gl.uniform1f(u.uBgOpaque, f.bgClearOpaque ? 1.0 : 0.0);
    gl.uniform3fv(u.uBgColor, f.bgColor);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }
}
