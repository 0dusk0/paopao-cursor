export function hexToRgb01(hex) {
  const s = hex.replace('#', '');
  const n = parseInt(s, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgb01ToHex([r, g, b]) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

export function mixRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function luminance(rgb) {
  return 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
}

export function deriveShadingTriad(hex, coolShadow = true) {
  const base = hexToRgb01(hex);
  const lum = luminance(base);
  const litAmt = lum < 0.35 ? 0.24 : lum > 0.8 ? 0.35 : 0.26;
  const lit = mixRgb(base, [1, 1, 1], litAmt);
  const shadTint = coolShadow ? [0.64, 0.70, 0.76] : [0.74, 0.65, 0.62];
  const shad = [
    base[0] * (0.68 + 0.22 * shadTint[0]),
    base[1] * (0.68 + 0.22 * shadTint[1]),
    base[2] * (0.68 + 0.22 * shadTint[2]),
  ];
  return { base, lit, shad };
}

export const PAOPAO_LIST = ['dusk', 'shu', 'nian', 'si'];

export const PAOPAOS = Object.freeze({
  dusk: {
    id: 'dusk',
    index: 0,
    name: '夕泡泡',
    enName: 'Dusk',
    swatch: '#575D65',
    accentSwatch: '#148495',
    eyeSwatch: '#F78A1A',
    markColor: '#148495',
    voice: {
      pitch: 0.94,
      loud: ['huff1', 'huff2', 'huff3'],
      soft: ['mew1', 'mew2'],
      happy: 'purr',
      sleep: 'sleep',
      tap: 'pat',
    },
    palette: {
      bodyBase: hexToRgb01('#575D65'),
      bodyLit:  hexToRgb01('#757E88'),
      bodyShad: hexToRgb01('#3A3F47'),
      accentBase: hexToRgb01('#148495'),
      accentLit:  hexToRgb01('#30B2C4'),
      accentShad: hexToRgb01('#085262'),
      accentSwirl: hexToRgb01('#063D4A'),
      cordBase: hexToRgb01('#D02624'),
      cordLit:  hexToRgb01('#EB463E'),
      cordShad: hexToRgb01('#8C1212'),
      tagGoldBase: hexToRgb01('#E8BE42'),
      tagGoldLit:  hexToRgb01('#F8D86A'),
      tagGoldShad: hexToRgb01('#B88D22'),
      tagRedBase:  hexToRgb01('#E0352B'),
      tagRedLit:   hexToRgb01('#F5564A'),
      tagRedShad:  hexToRgb01('#A61C15'),
      eyeTop:   hexToRgb01('#FFB12A'),
      eyeBot:   hexToRgb01('#EC6B12'),
      browFill: hexToRgb01('#1FA2B4'),
      browEdge: hexToRgb01('#0A505E'),
      waistFill: hexToRgb01('#E0C698'),
      waistEdge: hexToRgb01('#34383E'),
      outline: hexToRgb01('#1A1B1E'),
      inkDark: hexToRgb01('#121417'),
      sticker: hexToRgb01('#F6F6F3'),
      tongue:  hexToRgb01('#EA8B7E'),
      blush:   hexToRgb01('#E87D84'),
    },
  },
  shu: {
    id: 'shu',
    index: 1,
    name: '黍泡泡',
    enName: 'Shu',
    swatch: '#F5F7F8',
    accentSwatch: '#2835A8',
    eyeSwatch: '#ACD0AA',
    markColor: '#2835A8',
    voice: {
      pitch: 1.04,
      loud: ['meow1', 'meow2', 'meow3', 'meow4'],
      soft: ['mew1', 'mew2'],
      happy: 'purr',
      sleep: 'sleep',
      tap: 'pat',
    },
    palette: {
      bodyBase: hexToRgb01('#F5F7F8'),
      bodyLit:  hexToRgb01('#FFFFFF'),
      bodyShad: hexToRgb01('#D4DCE3'),
      yelBase:  hexToRgb01('#E7D13D'),
      yelLit:   hexToRgb01('#F7E668'),
      yelShad:  hexToRgb01('#C0A820'),
      hornMid:  hexToRgb01('#8E95D8'),
      hornBlue: hexToRgb01('#2835A8'),
      hornBLit: hexToRgb01('#4454D2'),
      hornBShad: hexToRgb01('#16207E'),
      tailBase: hexToRgb01('#2333A6'),
      tailLit:  hexToRgb01('#3D50D0'),
      tailShad: hexToRgb01('#141F72'),
      tailSwirl: hexToRgb01('#0E165A'),
      beadBase: hexToRgb01('#E4ECE9'),
      beadLit:  hexToRgb01('#FFFFFF'),
      beadShad: hexToRgb01('#ABBDB8'),
      cordBase: hexToRgb01('#F0F3F5'),
      cordLit:  hexToRgb01('#FFFFFF'),
      cordShad: hexToRgb01('#C0CBD4'),
      tagBase:  hexToRgb01('#DF4524'),
      tagLit:   hexToRgb01('#F05C36'),
      tagShad:  hexToRgb01('#B23016'),
      eyeTop:   hexToRgb01('#BBE0B8'),
      eyeBot:   hexToRgb01('#96C294'),
      eyeFill:  hexToRgb01('#ACD0AA'),
      browFill: hexToRgb01('#AEB5BC'),
      browEdge: hexToRgb01('#737B84'),
      checkFill: hexToRgb01('#969EA6'),
      checkEdge: hexToRgb01('#6B737C'),
      outline: hexToRgb01('#232020'),
      inkDark: hexToRgb01('#171B18'),
      sticker: hexToRgb01('#F6F6F3'),
      tongue:  hexToRgb01('#EA9282'),
      blush:   hexToRgb01('#F5A8A8'),
    },
  },
  nian: {
    id: 'nian',
    index: 2,
    name: '年泡泡',
    enName: 'Nian',
    swatch: '#FAF6F2',
    accentSwatch: '#CD2620',
    eyeSwatch: '#C6B0D6',
    markColor: '#CD2620',
    voice: {
      pitch: 1.12,
      loud: ['yip1', 'yip2', 'yip3'],
      soft: ['yiplow1', 'yiplow2'],
      happy: 'foxchatter',
      sleep: 'dogsleep',
      tap: 'pat',
    },
    palette: {
      bodyBase: hexToRgb01('#FAF6F2'),
      bodyLit:  hexToRgb01('#FFFFFF'),
      bodyShad: hexToRgb01('#DDD3CC'),
      redBase:  hexToRgb01('#CD2620'),
      redLit:   hexToRgb01('#E84538'),
      redShad:  hexToRgb01('#8C1311'),
      tailBase: hexToRgb01('#CC251F'),
      tailLit:  hexToRgb01('#EA483A'),
      tailShad: hexToRgb01('#86120F'),
      tailSwirl: hexToRgb01('#6A0D0B'),
      beadBase: hexToRgb01('#F2E0B0'),
      beadLit:  hexToRgb01('#FFF7D8'),
      beadShad: hexToRgb01('#BCA46E'),
      cordBase: hexToRgb01('#781A18'),
      cordLit:  hexToRgb01('#A02824'),
      goldBase: hexToRgb01('#E2BA4A'),
      goldLit:  hexToRgb01('#F4D46C'),
      goldShad: hexToRgb01('#A88528'),
      sashRed:  hexToRgb01('#CA2A23'),
      eyeTop:   hexToRgb01('#D4BFE4'),
      eyeBot:   hexToRgb01('#B398C8'),
      eyeFill:  hexToRgb01('#C6B0D6'),
      browFill: hexToRgb01('#D0362C'),
      browEdge: hexToRgb01('#8C1814'),
      drool:    hexToRgb01('#98DCF0'),
      outline: hexToRgb01('#232020'),
      inkDark: hexToRgb01('#171B18'),
      sticker: hexToRgb01('#F6F6F3'),
      tongue:  hexToRgb01('#EA9282'),
      blush:   hexToRgb01('#F5A8A8'),
    },
  },
  si: {
    id: 'si',
    index: 3,
    name: '祀泡泡',
    enName: 'Si',
    swatch: '#FAFBF9',
    accentSwatch: '#6BCBE8',
    eyeSwatch: '#7AD4EE',
    markColor: '#6684C4',
    voice: {
      pitch: 1.18,
      loud: ['squeak1', 'squeak2', 'squeak3'],
      soft: ['peep1', 'peep2'],
      happy: 'purr',
      sleep: 'hamsleep',
      tap: 'pat',
    },
    palette: {
      bodyBase: hexToRgb01('#FAFBF9'),
      bodyLit:  hexToRgb01('#FFFFFF'),
      bodyShad: hexToRgb01('#DCE2DE'),

      hornLoBase: hexToRgb01('#AEB6BC'),
      hornLoLit:  hexToRgb01('#D0D7DC'),
      hornLoShad: hexToRgb01('#7D858B'),
      hornHiBase: hexToRgb01('#3C4045'),
      hornHiLit:  hexToRgb01('#585E64'),
      hornHiShad: hexToRgb01('#222528'),

      greenBase: hexToRgb01('#B7DF9F'),
      greenLit:  hexToRgb01('#D6F2C2'),
      greenShad: hexToRgb01('#86B66F'),

      tailBase:  hexToRgb01('#484D52'),
      tailLit:   hexToRgb01('#666D74'),
      tailShad:  hexToRgb01('#2B2E32'),
      tailSwirl: hexToRgb01('#1C1F22'),

      beadBase:  hexToRgb01('#F6DC42'),
      beadLit:   hexToRgb01('#FFF282'),
      beadShad:  hexToRgb01('#CCA618'),

      blueBase:  hexToRgb01('#6785C6'),
      blueLit:   hexToRgb01('#8FA9E4'),
      blueShad:  hexToRgb01('#445C96'),
      tagYelBase: hexToRgb01('#F8E14E'),
      tagYelLit:  hexToRgb01('#FFF48C'),
      tagYelShad: hexToRgb01('#CEAB1A'),

      eyeTop:    hexToRgb01('#85DCF4'),
      eyeBot:    hexToRgb01('#5EC4E8'),
      eyeFill:   hexToRgb01('#73D2F0'),
      browFill:  hexToRgb01('#94D478'),
      browEdge:  hexToRgb01('#4D8840'),
      blush:     hexToRgb01('#E88C84'),
      waistFill: hexToRgb01('#BCE0A8'),
      waistEdge: hexToRgb01('#7EA86A'),
      outline:   hexToRgb01('#1E2220'),
      inkDark:   hexToRgb01('#191D1B'),
      sticker:   hexToRgb01('#F6F6F3'),
      tongue:    hexToRgb01('#EE9288'),
    },
  },
});

export function getPaopao(id) {
  return PAOPAOS[id] || PAOPAOS.dusk;
}
