/*
  Anika weds Dev, a scroll-told wedding page by Meteolex (meteolex.in).
  No libraries and no build step. Everything on the page comes from three places:

    1. The stage   #c      a canvas with the curtains and, behind them, a photo that a camera travels over
    2. The garden  #bloom  one fixed canvas over the whole page: petals, garland, rings, wishes, gold dust
    3. The page            ordinary HTML in tall sections with a sticky inner box; onScroll() turns the
                           scroll position into a number from 0 to 1 and moves things by that number

  Two loops draw: stageFrame() for the stage and petalFrame() for the garden. Both stop when nothing moves.
  People who ask their device for less motion get the same story without the movement (reducedMotion).
*/
'use strict';

(() => {
  const $ = (i) => document.getElementById(i),
    stage = $('stage'),
    canvas = $('c'),
    ctx = canvas.getContext('2d', {
      alpha: false,
    }),
    reducedMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;
  /* clamp keeps x between a and b. smooth turns x into 0 to 1 between a and b, with a soft start and end */
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
    smooth = (x, a, b) => {
      x = clamp((x - a) / (b - a));
      return x * x * (3 - 2 * x);
    };
  /* ---------- the stage ---------- */
  const ROWS = 26,
    drawn = new Float32Array(ROWS),
    speed = new Float32Array(ROWS); // how far each height of the curtain is drawn aside, and how fast it moves
  /*
    w, h, k   canvas size in real pixels, and real pixels per CSS pixel
    want      how far the hand asks the curtains to open, 0 to 1; o is how far they really are
    hand      the height the hand holds the cloth at, 0 top to 1 bottom; x0, y0 is where it took hold
    p, to     where the camera is on its journey, 0 to 1, and where the scroll wants it
    gone      how far the open curtains have slid off the screen
    r0        when the photo appeared, for its fade
  */
  const state = {
    w: 0,
    h: 0,
    k: 1,
    want: 0,
    hand: 0.55,
    from: 0,
    x0: 0,
    held: false,
    open: false,
    o: 0,
    ready: false,
    p: 0,
    to: 0,
    gone: 0,
    on: true,
  };
  let cloth = null,
    couple = null,
    layoutKey = '',
    lastFrame = 0,
    running = false,
    stageW = 0,
    stageH = 0;

  /* ---------- pictures ---------- */
  /* resolves once the picture is decoded, so the first drawImage doesn't stutter */
  const loadImage = (u) =>
    new Promise((y, n) => {
      const m = new Image();
      m.decoding = 'async';
      m.onload = () => (m.decode ? m.decode().catch(() => 0) : Promise.resolve()).then(() => y(m));
      m.onerror = n;
      m.src = u;
    });
  const BORDER_WIDTH = {
    p: 124,
    w: 78,
  }; // how much of each cloth picture is the woven gold border
  function halfSizes(m, x, w) {
    // the same cloth in six widths, so that tight folds stay smooth
    const a = [];
    for (let i = 0; i < 6; i++) {
      const c = document.createElement('canvas'),
        g0 = a[i - 1];
      c.width = Math.max(2, Math.round(w / 1.6 ** i));
      c.height = m.height;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g0 ? g.drawImage(g0, 0, 0, c.width, c.height) : g.drawImage(m, x, 0, w, m.height, 0, 0, w, m.height);
      a.push(c);
    }
    return a;
  }
  const retry = (f, t = 3) =>
    f().catch((e) =>
      t ? new Promise((r) => setTimeout(r, 900)).then(() => retry(f, t - 1)) : Promise.reject(e),
    );
  /* 'p' pictures are for tall screens, 'w' for wide ones. The curtains come first, then the photo behind them */
  function loadScene() {
    const s = layoutKey;
    cloth = couple = null;
    Promise.all([
      retry(() => loadImage(`images/curtain-left-${s}.webp`)),
      retry(() => loadImage(`images/curtain-right-${s}.webp`)),
    ])
      .then((q) => {
        if (s !== layoutKey) return;
        const e = BORDER_WIDTH[s],
          [l, m] = q;
        cloth = [
          halfSizes(l, 0, l.width - e),
          halfSizes(l, l.width - e, e),
          halfSizes(m, 0, e),
          halfSizes(m, e, m.width - e),
        ];
        state.ready = true;
        canvas.classList.add('on');
        startStage();
        return retry(() => loadImage(`images/couple-${s}.webp`));
      })
      .then((m) => {
        if (m && s === layoutKey) {
          couple = m;
          state.r0 = performance.now();
          startStage();
          loadTiles();
        }
      })
      .catch(() => {});
  }
  const gradientStrip = (stops, w = 128) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = 1;
    const g = c.getContext('2d'),
      q = g.createLinearGradient(0, 0, w, 0);
    stops.forEach(([p, col]) => q.addColorStop(p, col));
    g.fillStyle = q;
    g.fillRect(0, 0, w, 1);
    return c;
  };
  const mirrorStops = (a) => a.map(([q, c]) => [1 - q, c]).reverse(),
    bothSides = (a) => [gradientStrip(a), gradientStrip(mirrorStops(a))];
  const dark = bothSides([
      [0, 'rgba(8,0,2,.86)'],
      [0.25, 'rgba(8,0,2,.5)'],
      [0.6, 'rgba(8,0,2,.16)'],
      [1, 'rgba(8,0,2,0)'],
    ]),
    dusk = bothSides([
      [0, 'rgba(10,1,3,.9)'],
      [0.45, 'rgba(10,1,3,.5)'],
      [0.85, 'rgba(10,1,3,.06)'],
      [1, 'rgba(10,1,3,0)'],
    ]),
    warm = bothSides([
      [0, 'rgba(255,176,96,0)'],
      [0.6, 'rgba(255,176,96,.10)'],
      [1, 'rgba(255,196,120,.42)'],
    ]);
  /*
    The photo is 4020 pixels wide. When the camera is close, sharp tiles are laid over the small version:
    file name, then x, y, width and height on the full photo. GLINTS are the mirrors and jewels that catch light.
  */
  const TILES = [
      ['0-0', 0, 150, 652, 1952],
      ['0-1', 650, 150, 1227, 1952],
      ['0-2', 1875, 150, 1227, 1952],
      ['0-3', 3100, 150, 922, 1952],
      ['1-0', 0, 2100, 652, 1952],
      ['1-1', 650, 2100, 1227, 1952],
      ['1-2', 1875, 2100, 1227, 1952],
      ['1-3', 3100, 2100, 922, 1952],
      ['2-0', 0, 4050, 652, 1952],
      ['2-1', 650, 4050, 1227, 1952],
      ['2-2', 1875, 4050, 1227, 1952],
      ['2-3', 3100, 4050, 922, 1952],
    ],
    GLINTS = [
      [1832, 5719], [2910, 4291], [3131, 5807], [1977, 3643], [1288, 5706], [2240, 3677], [2794, 5731], [2679, 4984],
      [1785, 5441], [2524, 2829], [2441, 3086], [2739, 4953], [2049, 4227], [1737, 5075], [1712, 3912], [1867, 3325],
      [1378, 5158], [1547, 5312], [1476, 5258], [1964, 3677], [3442, 5029], [2724, 5525], [1496, 4669], [2318, 4431],
      [1921, 5675], [2478, 5464], [2101, 5092], [3261, 4897], [3157, 5658], [1271, 4614], [1911, 5224], [2588, 5808],
      [2954, 3892], [2102, 5345], [3283, 5101], [1015, 5512], [2885, 4052], [1624, 3986], [1828, 2484], [1172, 4973],
      [1938, 2833], [2276, 2562], [1001, 5696], [1254, 5236], [2366, 5295], [2783, 5524], [2556, 3958], [2211, 4316],
      [2343, 3948], [3099, 5819], [1845, 5368], [1816, 3109], [2521, 4362], [2764, 4307], [2127, 4762], [2877, 5776],
      [2600, 2395], [2576, 4130], [1992, 5524], [1878, 4335], [1098, 5591], [2884, 3990], [1637, 4609], [2186, 3858],
      [2809, 4197], [2843, 5081], [2791, 5790], [2569, 3525], [1192, 5453], [1700, 5429], [1222, 5024], [1155, 5286],
      [3061, 5750], [3061, 4558], [3575, 5451], [2271, 1409], [3035, 4190], [1162, 4766], [2860, 5615], [1832, 2982],
      [3199, 5216], [3275, 5219], [2719, 5697], [1943, 4816], [2352, 4387], [2418, 5546], [3036, 4751], [2883, 4086],
      [3409, 4908], [2332, 4006], [2262, 3773], [1670, 4245], [1944, 5228], [2819, 5476], [2797, 4430], [1463, 4953],
      [2107, 4890], [3280, 4777], [2473, 3716], [2079, 4922], [2182, 5109], [1573, 5561], [2565, 2842], [2797, 3458],
      [2906, 4147], [1566, 5117], [3044, 4152], [2722, 4066], [2589, 5574], [2671, 4234], [1510, 5623], [2140, 4213],
      [2635, 3599], [1119, 5060], [3122, 5549], [3319, 5643], [2763, 3531], [2422, 5848], [2551, 3392], [2228, 5351],
      [1691, 4664], [1602, 4232], [1210, 5752], [1531, 5224], [2525, 5244], [1166, 5336], [1518, 4758], [1440, 5605],
      [1776, 5574], [1647, 5261], [2836, 4004], [2704, 3597], [2369, 5702], [2128, 4321], [2842, 3786], [2738, 3788],
      [1469, 5070], [2833, 5436], [2833, 5531], [2553, 4294], [1808, 2720], [2763, 5291], [2915, 5423], [3244, 5227],
      [2739, 3691], [1580, 5742], [2837, 4553], [2558, 5357], [3210, 4804], [1953, 4730], [3434, 4993], [3191, 5506],
      [2653, 4757], [2198, 4504], [2884, 4835], [2951, 4427], [2056, 4441], [2187, 5858], [1684, 5674], [3316, 5584],
      [1725, 5251], [966, 5744], [1743, 5538], [2746, 3364], [3120, 4747], [1791, 3908], [3260, 5369], [2874, 4589],
      [2549, 5839], [2269, 2267], [3108, 5061], [2785, 4610], [2033, 4541], [2249, 5458], [1693, 5598], [2141, 5343],
      [1250, 5282], [2404, 3032], [2092, 5588], [2732, 4786], [2526, 5289], [1646, 5353], [2205, 5535], [1500, 5710],
      [2061, 5386], [2806, 4886], [2142, 5168], [2016, 4394], [3203, 5018], [1841, 4768], [2693, 4304], [2019, 5691],
      [1279, 1135], [2382, 5775], [3331, 5466], [2171, 5399], [2331, 5743], [2775, 3424], [2363, 4632], [2701, 3644],
      [2201, 5791], [2845, 5736], [2010, 2191], [3399, 5570], [2790, 4390], [2726, 5835], [2868, 3860], [1727, 4836],
      [3353, 4997], [1957, 5574], [1527, 5402], [2252, 2413], [2848, 5292], [2633, 2295], [1708, 3763], [3033, 5448],
      [2695, 3415], [3200, 4603], [2482, 2840], [2671, 3817], [1361, 5314], [1703, 3683], [2472, 3067], [1925, 2563],
      [3387, 5143], [1957, 4847], [2195, 5589], [2432, 5723], [1103, 5093], [1395, 4502], [2459, 3153], [2299, 4584],
      [1303, 5048], [3274, 5562], [1837, 3493], [2106, 4834], [3286, 5068], [2984, 3977], [3595, 5177], [1197, 4889],
      [1362, 4785], [2756, 3882], [2656, 3747], [2697, 5315], [1815, 5102], [2945, 4307], [2895, 4642], [2889, 5038],
      [3205, 5176], [3412, 5321], [3536, 5642], [1778, 3713], [1671, 4567], [2814, 5849], [1650, 5062], [2967, 5511],
      [3440, 5683], [2952, 4188], [2155, 2018], [2471, 3870], [1316, 5459], [2649, 3853], [2127, 1490], [1464, 4567],
      [1790, 5715], [1630, 4852], [1008, 5786], [2556, 5152], [1698, 5210], [2534, 4439], [2669, 5505], [2944, 4493],
      [2337, 5328], [2854, 5854], [1759, 5763], [2355, 4705], [2689, 5611], [2935, 5820], [2177, 4571], [1993, 3953],
      [2027, 4270], [2043, 5653], [2425, 5007], [2124, 2016], [3259, 4669], [2249, 5124], [3381, 5364], [1534, 1767],
      [2456, 3412], [2470, 4697], [1636, 3944], [3176, 4767], [1279, 5669], [2710, 5108], [2080, 4367], [2778, 5142],
      [2571, 4653], [1177, 5568], [2254, 4511], [1609, 1882], [3312, 5690], [2384, 4343], [3111, 5110], [1837, 5610],
      [2893, 5548], [1807, 5838], [1838, 4366], [2925, 5750], [2638, 3352], [3630, 5401], [2445, 4365], [1885, 5592],
      [2494, 2011], [1089, 5554], [1548, 5357], [1344, 1090], [3103, 5313], [1080, 5747], [3208, 5568], [2765, 5593],
    ];
  const sparkle = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d');
    g.translate(48, 48);
    let q = g.createRadialGradient(0, 0, 0, 0, 0, 16);
    q.addColorStop(0, 'rgba(255,250,240,1)');
    q.addColorStop(0.25, 'rgba(255,226,180,.55)');
    q.addColorStop(1, 'rgba(255,200,130,0)');
    g.fillStyle = q;
    g.fillRect(-48, -48, 96, 96);
    for (const [a, b] of [
      [46, 1.3],
      [1.3, 40],
    ]) {
      g.beginPath();
      g.moveTo(-a, 0);
      g.quadraticCurveTo(0, 0, 0, -b);
      g.quadraticCurveTo(0, 0, a, 0);
      g.quadraticCurveTo(0, 0, 0, b);
      g.quadraticCurveTo(0, 0, -a, 0);
      g.fillStyle = 'rgba(255,244,224,.95)';
      g.fill();
    }
    return c;
  })();

  /* ---------- camera: every place is measured in the pixels of the full photo, 4020 wide ---------- */
  const PHOTO_PLACE = {
    p: [-372.2, 8710],
    w: [0, 6031],
  }; // where the first picture sits on the photo, top and height
  const CAMERA_STOPS = {
    // middle of the view, and how many photo pixels wide it is
    p: [
      [1330, 1500, 1300],
      [2350, 1980, 1330],
      [1730, 3090, 1250],
      [2130, 4560, 1500],
    ],
    w: [
      [1150, 1180, 1800],
      [2560, 1780, 1700],
      [1800, 2700, 1800],
      [2000, 4640, 2250],
    ],
  };
  /* the whole couple in view, before and after the journey: middle x, middle y, and width, in photo pixels */
  const restingView = () => {
    const p = layoutKey === 'p',
      z = p ? Math.max(state.w / 4020, state.h / 8710) : Math.max(state.w / 4020, state.h / 4600),
      vis = state.h / z;
    return [2010, p ? -372.2 + (8710 - vis) * 0.32 + vis / 2 : 590 + vis / 2, state.w / z];
  };
  /* how much scroll a move between two stops takes, and how much the pause at a stop takes */
  const TRAVEL = 1,
    PAUSE = 0.85,
    JOURNEY = 0.25 + 5 * TRAVEL + 4 * PAUSE + 0.5;
  function cameraAt(p) {
    // scroll 0 to 1 becomes a place on the photo; inside a stop the view keeps creeping closer
    const r = restingView(),
      a = [r, ...CAMERA_STOPS[layoutKey], r],
      t = p * JOURNEY - 0.25;
    let i = Math.floor(clamp(t, 0, JOURNEY) / (TRAVEL + PAUSE)),
      f = clamp(t, 0, JOURNEY) - i * (TRAVEL + PAUSE);
    if (i > 4) {
      i = 4;
      f = 9;
    }
    const A = i ? [a[i][0], a[i][1], a[i][2] * 0.93] : a[0],
      B = a[i + 1],
      m = f / TRAVEL,
      e = m < 1 ? m * m * m * (m * (6 * m - 15) + 10) : 1,
      c = [
        A[0] + (B[0] - A[0]) * e,
        A[1] + (B[1] - A[1]) * e,
        Math.exp(Math.log(A[2]) + (Math.log(B[2]) - Math.log(A[2])) * e),
      ];
    if (m > 1 && i < 4) c[2] *= 1 - 0.07 * clamp((f - TRAVEL) / PAUSE);
    return c;
  }
  /* line i fades in as the camera arrives at stop i, and out as it leaves */
  const lineOpacity = (p, i) => {
    const t = p * JOURNEY - 0.25,
      a = i * (TRAVEL + PAUSE) + TRAVEL;
    return smooth(t, a - 0.3, a) * (i < 4 ? 1 - smooth(t, a + PAUSE, a + PAUSE + 0.28) : 1);
  };
  let tiles = [];
  function loadTiles() {
    // the close-ups come in once the first picture is there, only those this screen will pass over
    if (tiles.s === layoutKey || !couple) return;
    tiles = [];
    tiles.s = layoutKey;
    const mine = tiles,
      h = state.h / state.w;
    TILES.filter(([, x, y, w, k]) =>
      CAMERA_STOPS[layoutKey].some(
        ([a, b, c]) => x < a + c / 2 && x + w > a - c / 2 && y < b + (c * h) / 2 && y + k > b - (c * h) / 2,
      ),
    ).forEach((t) =>
      retry(() => loadImage(`images/tiles/${t[0]}.webp`))
        .then((m) => {
          mine.push([m, ...t.slice(1), performance.now()]);
          startStage();
        })
        .catch(() => {}),
    );
  }
  let currentView = [2010, 2000, 4020];
  /* X() and Y() turn a place on the photo into a place on the screen */
  function drawPhoto(T) {
    const c = cameraAt(state.p),
      R = restingView()[2],
      [bt, bh] = PHOTO_PLACE[layoutKey],
      W = state.w,
      H = state.h,
      z = (W / c[2]) * (1.09 - 0.09 * state.o),
      X = (x) => W / 2 + (x - c[0]) * z,
      Y = (y) => H / 2 + (y - c[1]) * z;
    currentView = c;
    ctx.drawImage(couple, X(0), Y(bt), 4020 * z, bh * z);
    const a = smooth(R / c[2], 1.12, 1.5);
    if (a > 0)
      for (const [m, x, y, w, h, t] of tiles) {
        const l = X(x),
          u = Y(y);
        if (l > W || u > H || l + w * z < 0 || u + h * z < 0) continue;
        ctx.globalAlpha = a * smooth(performance.now() - t, 0, 400);
        ctx.drawImage(m, l, u, w * z, h * z);
      }
    ctx.globalAlpha = 1;
    if (!reducedMotion && state.o > 0.5) {
      // the mirrors on the dress and the jewels catch the light
      ctx.globalCompositeOperation = 'lighter';
      const g = smooth(state.o, 0.5, 1),
        q = Math.sqrt(z / state.k) * state.k;
      GLINTS.forEach(([x, y], i) => {
        const l = X(x),
          u = Y(y);
        if (l < -40 || u < -40 || l > W + 40 || u > H + 40) return;
        const b = Math.sin(T * (0.7 + (i % 11) * 0.09) + i * 2.399 + state.p * 60);
        if (b < 0.86) return;
        const s = (b - 0.86) / 0.14,
          d = (34 + (i % 5) * 12) * q * (0.5 + 0.5 * s);
        ctx.globalAlpha = s * 0.8 * g;
        ctx.drawImage(sparkle, l - d / 2, u - d / 2, d, d);
      });
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
  }

  /* ---------- size ---------- */
  function resizeStage() {
    const r = stage.getBoundingClientRect();
    if (!r.width) return;
    stageW = r.width;
    stageH = r.height;
    const tall = stageW / stageH < 0.8;
    state.k = Math.min(devicePixelRatio || 1, tall ? 3 : 2, (tall ? 1290 : 1920) / stageW);
    state.w = Math.round(stageW * state.k);
    state.h = Math.round(stageH * state.k);
    if (canvas.width !== state.w || canvas.height !== state.h) {
      canvas.width = state.w;
      canvas.height = state.h;
    }
    const s = tall ? 'p' : 'w';
    if (s !== layoutKey) {
      layoutKey = s;
      loadScene();
    }
    measureNames();
    measureScroll();
    startStage();
  }
  let nameWidths = [0, 0, 0],
    nameSize = 48;
  const measureNames = () => {
    nameSize = parseFloat(getComputedStyle($('n1')).fontSize);
    nameWidths = ['n1', 'and', 'n2'].map((i) => $(i).offsetWidth);
  };

  /* ---------- cloth ---------- */
  /*
    Each curtain is a column of ROWS points. Every point is on a spring, pulled toward targetAt() and toward its
    neighbours, so the cloth leads where the hand is and swings after it. drawStage() then cuts the cloth picture
    into thin strips and squeezes each one to the width its row has now: narrower strips read as deeper folds.
  */
  /* how far the cloth is drawn aside at height v, as a smooth curve through the points */
  const drawnAt = (v) => {
    const q = clamp(v) * (ROWS - 1),
      i = Math.min(ROWS - 2, q | 0),
      f = q - i,
      a = drawn[Math.max(0, i - 1)],
      b = drawn[i],
      c = drawn[i + 1],
      d = drawn[Math.min(ROWS - 1, i + 2)];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  };
  function targetAt(v, p) {
    // the hand leads, the rail and the hem follow
    const full = layoutKey === 'w' ? 0.8 : 0.83,
      all = smooth(p, 0.22, 1),
      near = Math.exp(-(((v - state.hand) / 0.42) ** 2)) * smooth(p, 0, 0.55) * 0.82;
    return full * (all + (1 - all) * near) * (1 - 0.05 * Math.cos(v * 6.3) * all);
  }
  function moveCloth(dt) {
    let e = 0;
    for (let i = 0; i < ROWS; i++) {
      const v = i / (ROWS - 1),
        g = targetAt(v, state.want);
      if (reducedMotion) {
        drawn[i] = g;
        speed[i] = 0;
        continue;
      }
      const l = drawn[Math.max(0, i - 1)],
        r = drawn[Math.min(ROWS - 1, i + 1)],
        a = (g - drawn[i]) * (62 - 34 * v) + (l + r - 2 * drawn[i]) * 420 - speed[i] * (9.5 - 4.2 * v);
      speed[i] += a * dt;
      e += Math.abs(speed[i]) + Math.abs(g - drawn[i]);
    }
    if (!reducedMotion)
      for (let i = 0; i < ROWS; i++) drawn[i] = clamp(drawn[i] + speed[i] * dt, -0.006, 0.93);
    return e;
  }
  /* one frame, back to front: photo, shadow, cloth, gold border, shade in the folds, warm light on the edge */
  function drawStage(T) {
    const W = state.w,
      H = state.h,
      half = W / 2,
      k = state.k;
    let mean = 0;
    for (const f of drawn) mean += f / ROWS;
    state.o = clamp(mean / (layoutKey === 'w' ? 0.8 : 0.83));
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#0d0204';
    ctx.fillRect(0, 0, W, H);
    if (couple && state.o > 0.002) {
      drawPhoto(T);
      ctx.globalAlpha = Math.max(
        0.38 * (1 - smooth(state.o, 0, 0.6)),
        1 - smooth(performance.now() - state.r0, 0, 900),
      );
      if (ctx.globalAlpha > 0.004) ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    if (!cloth) return;
    state.gone = state.open ? smooth(state.p * JOURNEY, 0, 0.85) : 0;
    if (state.gone > 0.995) return;
    const st = Math.max(6, Math.round(4 * k)),
      air = (v) => (reducedMotion ? 0 : Math.sin(T * 0.7 + v * 4.2) * 0.0035 * smooth(v, 0.05, 1)),
      wide = (y) => {
        const v = y / H;
        return Math.max(6, (1 - drawnAt(v) + air(v)) * half) + (state.o < 0.02 ? 1.5 * k : 0);
      };
    // every strip leans with the edge of the cloth, so the gold runs as one clean line
    let slide = 0;
    const lean = (d, m, sy, sh, x0, x1, y, w, h, o = 0) => {
      ctx.setTransform(1, 0, (x1 - x0) / h, 1, x0 + d * slide, y);
      ctx.drawImage(m, 0, sy, m.width, sh, 0, 0, w, h + o);
    };
    const E = [];
    for (let y = 0; y <= H + st; y += st) E.push(wide(y));
    slide = state.gone * (Math.max(...E) + 90 * k);
    const n = E.length - 1,
      rows = 3,
      sh = 70 * k,
      sp = Math.min(130 * k, half * 0.5),
      each = (f) => {
        for (let j = 0; j < n; j += rows) {
          const q = Math.min(rows, n - j);
          f(E[j], E[j + q], j * st, q * st);
        }
      };
    if (state.o > 0.004)
      each((a, b, y, h) => {
        const s = Math.min(sh, Math.max(1, (half - a) * 1.6));
        lean(-1, dark[0], 0, 1, a - 1, b - 1, y, s, h);
        lean(1, dark[1], 0, 1, W - a - s + 1, W - b - s + 1, y, s, h);
      });
    const th = cloth[0][0].height,
      sy = th / H,
      vw = cloth[0][0].width,
      ew = cloth[1][0].width,
      unit = half / (vw + ew),
      gold = (w) => Math.min(w * 0.5, ew * unit * (0.5 + 0.5 * clamp(w / half))),
      lvl = (q) => clamp(Math.floor(Math.log(1 / Math.max(q, 0.01)) / Math.log(1.6)), 0, 5),
      mid = (1 - mean) * half,
      gm = gold(mid),
      i = lvl(((mid - gm) / (vw * unit)) * Math.min(1, unit)),
      g = lvl((gm / (ew * unit)) * Math.min(1, unit)),
      out = 6 * k;
    for (let j = 0; j < n; j++) {
      const a = E[j],
        b = E[j + 1],
        y = j * st,
        ga = gold(a),
        gb = gold(b),
        t = y * sy,
        d = st * sy;
      lean(
        -1,
        cloth[0][i],
        t,
        d,
        a - ga - (a - ga + out),
        b - gb - (a - ga + out),
        y,
        a - ga + out + 2,
        st,
        1,
      );
      lean(-1, cloth[1][g], t, d, a - ga, b - ga, y, ga, st, 1);
      lean(1, cloth[3][i], t, d, W - a + ga - 2, W - b + gb - 2, y, a - ga + out + 2, st, 1);
      lean(1, cloth[2][g], t, d, W - a, W - b, y, ga, st, 1);
    }
    const lit = smooth(state.o, 0.01, 0.4);
    if (lit > 0) {
      ctx.globalAlpha = 0.7 * lit * clamp(mean * 1.3);
      each((a, b, y, h) => {
        lean(-1, dusk[0], 0, 1, 0, b - a, y, a, h);
        lean(1, dusk[1], 0, 1, W - a, W - b, y, a, h);
      });
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = lit * (layoutKey === 'p' ? 0.62 : 0.42);
      each((a, b, y, h) => {
        const s = Math.min(sp, a);
        lean(-1, warm[0], 0, 1, a - s, b - s, y, s, h);
        lean(1, warm[1], 0, 1, W - a, W - b, y, s, h);
      });
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    placeNames();
  }
  function placeNames() {
    // one name on each curtain; when the curtains part, the names meet
    const o = smooth(state.o, 0.15, 0.95),
      y0 = stageH * 0.4,
      y1 =
        layoutKey === 'p'
          ? Math.min(stageH * 0.79, stageH * 0.954 - 92 - nameSize)
          : Math.min(stageH * 0.8, stageH * 0.954 - (stageH < 480 ? 38 : 76) - nameSize * 0.72),
      small = layoutKey === 'p' ? 0.9 : 0.56,
      y = y0 + (y1 - y0) * o,
      gap = nameSize * 0.24,
      all = nameWidths[0] + nameWidths[1] + nameWidths[2] + 2 * gap,
      fit = Math.min(1, (stageW * 0.88) / all) * small,
      edge = layoutKey === 'p' ? stageW * 0.057 : stageW * 0.021;
    const c1 = -(stageW / 4 + edge / 2),
      c2 = -c1,
      e1 = (-all / 2 + nameWidths[0] / 2) * fit,
      e2 = (all / 2 - nameWidths[2] / 2) * fit,
      em = (-all / 2 + nameWidths[0] + gap + nameWidths[1] / 2) * fit,
      put = (i, x, w, s) => {
        $(i).style.transform =
          `translate(${(x - w / 2).toFixed(2)}px,${y.toFixed(2)}px) scale(${s.toFixed(4)})`;
      };
    const room1 = Math.min(1, ((stageW / 2 - edge * 2) * 0.86) / Math.max(nameWidths[0], nameWidths[2])),
      s = room1 + (fit - room1) * o;
    put('n1', c1 + (e1 - c1) * o, nameWidths[0], s);
    put('n2', c2 + (e2 - c2) * o, nameWidths[2], s);
    put('and', em, nameWidths[1], fit);
    $('and').style.opacity = smooth(state.o, 0.72, 1);
  }

  /* ---------- time ---------- */
  const WORDS = window.WORDS,
    lines = [0, 1, 2, 3, 4].map((i) => $('l' + i)),
    portraits = [...document.querySelectorAll('.look')],
    endSection = $('end'),
    openSection = $('open');
  let openTravel = 1;
  function measureScroll() {
    openTravel = Math.max(1, openSection.offsetHeight - stageH);
  }
  /* the scroll only sets targets and CSS variables here; the canvases pick them up in their own frames */
  function onScroll() {
    const h = innerHeight;
    state.to = clamp(-openSection.getBoundingClientRect().top / openTravel);
    state.on = state.to < 1 || openSection.getBoundingClientRect().bottom > 0;
    portraits.forEach(movePortrait);
    moveWeek(h);
    moveMet(h);
    openCard(h);
    const r = endSection.getBoundingClientRect(),
      p = clamp(-r.top / Math.max(1, r.height - h));
    endSection.style.setProperty('--q', reducedMotion ? 1 : smooth(p, 0.02, 0.62).toFixed(4));
    const s = reducedMotion ? 1 : smooth(p, 0.56, 0.86);
    endSection.style.setProperty('--s', s.toFixed(4));
    $('next').inert = s < 0.5;
    if ($('cam').getBoundingClientRect().top < h * 2.2) loadShots();
    if (state.on) startStage();
  }
  /* FACES: where the face is on each portrait, x, y and radius as parts of the picture, so petals keep off it */
  const PORTRAIT_ZOOM = 1.5,
    mix = (a, b, t) => a + (b - a) * t,
    FACES = [
      [0.45, 0.21, 0.115],
      [0.42, 0.24, 0.135],
    ];
  function movePortrait(e, i) {
    // the photo stays put while the scroll moves over it like a slow camera
    const h = innerHeight,
      r = e.getBoundingClientRect();
    if (r.bottom < -h || r.top > h * 2) {
      e.F = null;
      return;
    }
    const f = (e.f ||= e.querySelector('figure')),
      im = (e.im ||= f.querySelector('img')),
      T = (e.T ||= e.querySelector('.say')),
      pin = (e.pin ||= e.querySelector('.pin')),
      v = (e.v ||= e.querySelector('.veil')),
      q = (e.q ||= [...T.querySelectorAll('p')]);
    const ph = pin.offsetHeight,
      pt = r.height - ph * 2.1,
      w = f.offsetWidth,
      H = f.offsetHeight,
      p = reducedMotion ? 1 : clamp((-r.top - pt) / (ph * 1.1)),
      wide = w < innerWidth * 0.9,
      fr = pin.getBoundingClientRect();
    e.style.setProperty('--r', reducedMotion ? 1 : smooth((h - r.top) / h, 0.3, 1.15).toFixed(4));
    const bw = w * PORTRAIT_ZOOM,
      bh = H * PORTRAIT_ZOOM,
      c = Math.max(bw / 1920, bh / 2880),
      at = (x, y) => [
        x * 1920 * c - (1920 * c - bw) * 0.5,
        y * 2880 * c - (2880 * c - bh) * (wide ? 0.1 : 0.3),
      ];
    let z,
      a,
      rot = 0,
      dark = 0;
    if (i === 0) {
      const t = smooth(p, 0.3, 0.85);
      z = mix(1, 1 / PORTRAIT_ZOOM, t);
      a = at(mix(0.5, 0.47, t), wide ? mix(0.52, 0.32, t) : mix(0.405, 0.42, t));
    } else {
      const t = smooth(p, 0.5, 0.95);
      z = mix(0.8, 1, t);
      rot = (1 - t) * Math.sin(p * 15) * 2.1;
      a = at(
        mix(0.5 + (1 - t) * Math.sin(p * 15 + 0.8) * 0.035, 0.46, t),
        wide ? mix(0.3, 0.245, t) : mix(0.4, 0.3, t),
      );
      dark = t;
    }
    if (reducedMotion) z = 1 / PORTRAIT_ZOOM;
    const pad = 16 * smooth(Math.abs(rot), 0, 0.3),
      tx = clamp(w / 2 - a[0] * z, w - bw * z + pad, -pad),
      ty = clamp(H * 0.46 - a[1] * z, H - bh * z + pad, -pad);
    im.style.transform = `translate(${(w / 2).toFixed(1)}px,${(H / 2).toFixed(1)}px) rotate(${rot.toFixed(3)}deg) translate(${(tx - w / 2).toFixed(1)}px,${(ty - H / 2).toFixed(1)}px) scale(${z.toFixed(4)})`;
    v.style.opacity = (dark * 0.85).toFixed(3);
    const [X, Y] = at(FACES[i][0], FACES[i][1]),
      left = wide && i ? innerWidth - w : 0;
    e.F = {
      x: left + X * z + tx,
      y: fr.top + Y * z + ty,
      r: FACES[i][2] * 1920 * c * z,
      top: fr.top,
      bottom: fr.bottom,
    };
    if (!reducedMotion) {
      const o = smooth(p, 0.04, 0.16) * (1 - smooth(p, 0.42, 0.52)),
        o2 = smooth(p, 0.56, 0.68);
      [
        [q[0], o],
        [q[1], o2],
      ].forEach(([d, x]) => {
        d.style.opacity = x.toFixed(3);
        d.style.transform = `translateY(${((1 - x) * 0.8).toFixed(3)}rem)`;
      });
    }
  }
  function showLines() {
    if (!state.sprinkled && state.p > 0.5 && lineOpacity(state.p, 4) > 0.7) {
      state.sprinkled = true;
      throwPetals(24);
    }
    const o = 1 - smooth(state.p * JOURNEY, 0.05, 0.5);
    $('names').style.opacity = $('low').style.opacity = o;
    lines.forEach((e, i) => {
      const a = lineOpacity(state.p, i);
      e.style.opacity = a.toFixed(3);
      e.style.transform = reducedMotion ? '' : `translateY(${((1 - a) * 1.1).toFixed(3)}rem)`;
    });
  }
  /* four small spring steps per frame keep the cloth steady; the loop ends once everything has settled */
  function stageFrame(t) {
    const dt = Math.min(0.034, (t - lastFrame) / 1000 || 0.016);
    lastFrame = t;
    let e = 0;
    for (let i = 0; i < 4; i++) e = moveCloth(dt / 4);
    const d = state.to - state.p;
    state.p = reducedMotion || Math.abs(d) < 0.00002 ? state.to : state.p + d * (1 - Math.exp(-dt * 9));
    if (
      state.gone > 0.99 &&
      state.p === state.to &&
      !tiles.some((q) => t - q[5] < 500) &&
      (state.odd = !state.odd)
    ) {
      requestAnimationFrame(stageFrame);
      return;
    }
    drawStage(t / 1000);
    showLines();
    if (state.open && document.documentElement.classList.contains('gate') && state.o > 0.55) {
      document.documentElement.classList.remove('gate');
      resizeStage();
      onScroll();
      resizePetals();
    }
    if (
      !document.hidden &&
      state.on &&
      ((state.ready && !reducedMotion) ||
        e > 0.002 ||
        state.p !== state.to ||
        (couple && t - state.r0 < 1000) ||
        tiles.some((q) => t - q[5] < 500))
    )
      requestAnimationFrame(stageFrame);
    else running = false;
  }
  function startStage() {
    if (!running) {
      running = true;
      lastFrame = performance.now();
      requestAnimationFrame(stageFrame);
    }
  }

  /* ---------- hands ---------- */
  function openCurtains() {
    state.open = true;
    state.want = 1;
    stage.classList.add('open');
    playMusic(true);
    throwPetals(26);
    startStage();
  }
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || state.open || !state.ready) return;
    state.held = true;
    state.x0 = e.clientX;
    state.y0 = e.clientY;
    state.hand = clamp(e.clientY / stageH, 0.15, 0.85);
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('held');
    startStage();
  });
  stage.addEventListener('pointermove', (e) => {
    if (!state.held) return;
    const d = Math.hypot(e.clientX - state.x0, (e.clientY - state.y0) * 0.6);
    state.want = clamp(d / (Math.min(stageW, 900) * 0.55), 0, 0.96);
    stage.classList.toggle('moving', state.want > 0.06);
    startStage();
  });
  const letGo = (e) => {
    if (!state.held) return;
    state.held = false;
    stage.classList.remove('held', 'moving');
    const tap = state.want < 0.03;
    if (tap || state.want > 0.24) openCurtains();
    else {
      state.want = 0;
      startStage();
    }
  };
  stage.addEventListener('pointerup', letGo);
  stage.addEventListener('pointercancel', letGo);
  $('b').addEventListener('click', openCurtains);

  /* ---------- sound ---------- */
  let song = null,
    audio = null;
  const soundButton = $('snd');
  function playMusic(on) {
    if (!song) {
      song = new Audio('audio/music.mp3');
      song.loop = true;
      song.volume = 0.6;
      song.addEventListener('play', showSoundState);
      song.addEventListener('pause', showSoundState);
    }
    soundButton.hidden = false;
    if (on) {
      const p = song.play();
      if (p) p.catch(showSoundState);
    } else song.pause();
    showSoundState();
  }
  function showSoundState() {
    const on = song && !song.paused;
    soundButton.classList.toggle('on', on);
    soundButton.setAttribute('aria-label', on ? soundButton.dataset.off : soundButton.dataset.on);
  }
  soundButton.addEventListener('click', () => {
    state.mute = song && !song.paused;
    playMusic(!state.mute);
  });
  document.addEventListener('visibilitychange', () => {
    if (song && !state.mute) document.hidden ? song.pause() : state.open && playMusic(true);
    startStage();
  });
  function shutterSound() {
    // a camera shutter: two short bursts, made on the spot
    if (state.mute) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      audio.resume();
      for (const [t, v, f] of [
        [0, 0.5, 2600],
        [0.075, 0.34, 1700],
      ]) {
        const n = (audio.sampleRate * 0.05) | 0,
          b = audio.createBuffer(1, n, audio.sampleRate),
          d = b.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 5;
        const s = audio.createBufferSource(),
          q = audio.createBiquadFilter(),
          g = audio.createGain();
        s.buffer = b;
        q.type = 'bandpass';
        q.frequency.value = f;
        q.Q.value = 0.8;
        g.gain.value = v;
        s.connect(q).connect(g).connect(audio.destination);
        s.start(audio.currentTime + t);
      }
    } catch (e) {}
  }

  /* ---------- the reader takes the photos ---------- */
  /* the four photos, in the order the reader takes them */
  const FILM = ['camera-1', 'camera-2', 'camera-3', 'camera-4'],
    printSlots = [...$('prints').children];
  let photosTaken = 0,
    shotsLoaded = false;
  function loadShots() {
    if (shotsLoaded) return;
    shotsLoaded = true;
    retry(() => loadImage('images/rings.webp'))
      .then((m) => {
        garden.rings = m;
        startPetals();
      })
      .catch(() => {});
    FILM.forEach((f, i) => {
      const m = new Image();
      if (!i)
        m.onload = () => {
          $('shot').src = m.src;
        };
      m.src = `images/${f}.webp`;
    });
  }
  const showShot = (i) => {
    $('shot').src = `images/${FILM[i]}.webp`;
    $('shot').alt = WORDS.camera.alts[i];
  };
  function takePhoto() {
    if (photosTaken >= FILM.length) return;
    shutterSound();
    const v = $('view'),
      f = $('flash');
    f.classList.remove('go');
    void f.offsetWidth;
    f.classList.add('go');
    v.classList.add('kick');
    setTimeout(() => v.classList.remove('kick'), 60);
    const i = photosTaken++,
      b = document.createElement('button'),
      m = document.createElement('img');
    b.type = 'button';
    b.setAttribute('aria-label', WORDS.camera.alts[i]);
    m.src = `images/${FILM[i]}-thumb.webp`;
    m.alt = '';
    b.append(m);
    b.addEventListener('click', () => {
      if (photosTaken >= FILM.length) showShot(i);
    });
    printSlots[i].replaceChildren(b);
    if (photosTaken < FILM.length) {
      showShot(photosTaken);
      throwPetals(8);
    } else {
      throwPetals(30);
      $('cam').classList.add('done');
      const r = document.createElement('button');
      r.type = 'button';
      r.textContent = WORDS.camera.again;
      r.addEventListener('click', () => {
        photosTaken = 0;
        printSlots.forEach((c) => c.replaceChildren());
        $('cam').classList.remove('done');
        $('say').textContent = WORDS.camera.tap;
        showShot(0);
        $('shutter').focus();
      });
      $('say').replaceChildren(WORDS.camera.done, r);
    }
  }
  $('shutter').addEventListener('click', takePhoto);
  $('view').addEventListener('click', takePhoto);

  /* ---------- send it on ---------- */
  const friendInput = $('who'),
    pageUrl = location.protocol === 'https:' ? location.origin + location.pathname : '';
  function writeInvite() {
    const n = friendInput.value.trim(),
      u = pageUrl ? ' ' + pageUrl + (n ? '?to=' + encodeURIComponent(n) : '') : '';
    $('card').textContent = n ? `${n}, ${WORDS.end.turn}.` : '';
    $('wa').href =
      'https://wa.me/?text=' +
      encodeURIComponent(
        (n ? `${WORDS.end.friend} ${n}, ${WORDS.end.turn}. ` : '') +
          WORDS.end.message.replace(/:$/, u ? ':' : '.') +
          u,
      );
  }
  friendInput.addEventListener('input', writeInvite);
  writeInvite();
  $('next').addEventListener('submit', (e) => e.preventDefault());
  const guestName = (new URLSearchParams(location.search).get('to') || '')
    .replace(/[^\p{L}\p{M}\p{N} .'-]/gu, '')
    .trim()
    .slice(0, 24);
  if (guestName) $('hint').textContent = `${guestName}, ${WORDS.pull}`;

  /* ---------- flowers: real petals drifting past, and a garland that strings itself as the page moves ---------- */
  /* images/flowers.webp is one sheet: b big soft ones, p petals, s star jasmine (spare), r roses, m jasmine, l leaves. Each: x, y, size */
  const SPRITES = {
      b0: [0, 0, 320],
      b1: [320, 0, 320],
      b2: [640, 0, 320],
      bm: [960, 0, 320],
      p0: [0, 320, 192],
      p1: [192, 320, 192],
      p2: [384, 320, 192],
      p3: [576, 320, 192],
      p4: [768, 320, 192],
      p5: [960, 320, 192],
      p6: [1152, 320, 192],
      p7: [0, 512, 192],
      p8: [192, 512, 192],
      s0: [384, 512, 192],
      r0: [576, 512, 160],
      r1: [736, 512, 160],
      r2: [896, 512, 160],
      m0: [1056, 512, 144],
      m1: [1200, 512, 144],
      m2: [0, 704, 144],
      m3: [144, 704, 144],
      l0: [288, 704, 144],
      l1: [432, 704, 144],
      l2: [576, 704, 144],
    },
    petalCanvas = $('bloom'),
    petalCtx = petalCanvas.getContext('2d'),
    cameraSection = $('cam');
  /*
    w, h, k   size in CSS pixels, and real pixels per CSS pixel
    y, wind   the scroll position and its speed: fast scrolling blows the petals about
    im, rings the flower sheet and the ring sheet; C holds the garland's beads, drawn once
    P, X      petals that always drift, and petals thrown once
    L         the garland's threads, each a list of beads N
    W, F      wishes floating up, and gold dust from the wax seal
    low       0, 1 or 2: fewer petals and pixels when the device can't keep up
    px, py    the pointer, and vx, vy its push
    keep      boxes on the screen that petals fade out near
  */
  const garden = {
    w: 0,
    h: 0,
    k: 1,
    y: 0,
    last: 0,
    wind: 0,
    run: false,
    im: null,
    rings: null,
    P: [],
    X: [],
    L: [],
    W: [],
    F: [],
    slow: 0,
    low: 0,
    px: -999,
    py: -999,
    vx: 0,
    vy: 0,
    met: false,
    spring: 0,
    keep: [],
  };
  const random = (a, b) => a + Math.random() * (b - a),
    pick = (a) => a[(Math.random() * a.length) | 0],
    PETALS = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
  const overshoot = (t) => {
    t = clamp(t) - 1;
    return 1 + 2.4 * t * t * t + 1.4 * t * t;
  };
  function drawSprite(g, n, x, y, w, h, a) {
    const q = SPRITES[n];
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.drawImage(garden.im, q[0], q[1], q[2], q[2], -w / 2, -h / 2, w, h);
    g.restore();
  }
  function newPetal(near, i = 0, n = 1) {
    // the big soft ones keep to the sides, the small ones may wander
    if (near) {
      const left = i % 2;
      return {
        n: pick(['b0', 'b1', 'b2', 'bm']),
        near,
        left,
        x: garden.w * (left ? random(-0.05, 0.03) : random(0.97, 1.05)),
        y: (garden.h * (i + random(0.2, 0.8))) / n,
        s: random(0.8, 1.15) * (garden.w < 700 ? 120 : 190),
        par: 1.35,
        fall: random(20, 34),
        a: random(0, 6),
        va: random(-0.25, 0.25),
        f: random(0, 6),
        vf: random(0.25, 0.5),
        p: random(0, 6),
        vx: 0,
        vy: 0,
      };
    }
    const d = random(0, 1),
      f = Math.random();
    return {
      n: f < 0.8 ? pick(PETALS) : pick(['m0', 'm1']),
      x: random(0, garden.w),
      y: (garden.h * (i + Math.random())) / n,
      s: (13 + 21 * d * d + (f >= 0.8 ? 2 : 0)) * (garden.w < 700 ? 1 : 1.35),
      par: 0.35 + 0.55 * d,
      fall: 16 + 30 * d,
      a: random(0, 6),
      va: random(-0.7, 0.7),
      f: random(0, 6),
      vf: f < 0.8 ? random(0.7, 1.6) : 0.3,
      flat: f >= 0.8,
      p: random(0, 6),
      vx: 0,
      vy: 0,
    };
  }
  function sowPetals() {
    garden.P = [];
    if (reducedMotion) return;
    const f = [1, 0.6, 0.35][garden.low],
      n = Math.round((garden.w < 700 ? 13 : 24) * f),
      m = Math.round((garden.w < 700 ? 2 : 4) * f);
    for (let i = 0; i < n; i++) garden.P.push(newPetal(false, i, n));
    for (let i = 0; i < m; i++) garden.P.push(newPetal(true, i, m));
  }
  function throwPetals(n, x, y) {
    // a handful thrown from above, and a puff where the finger was
    if (reducedMotion || !garden.im) return;
    const cap = ((garden.w < 700 ? 44 : 70) * [1, 0.6, 0.35][garden.low]) | 0;
    n = Math.min(n, cap - garden.X.length);
    for (let i = 0; i < n; i++) {
      const q = newPetal(false),
        here = x !== undefined && i < n * 0.45,
        a = random(0, 6.28),
        v = random(60, 250);
      q.s *= random(1, 1.5);
      q.once = true;
      if (here) {
        q.x = x;
        q.y = y;
        q.vx = Math.cos(a) * v;
        q.vy = Math.sin(a) * v - 90;
      } else {
        q.y = random(-0.7, -0.03) * garden.h;
        q.fall *= 2.4;
      }
      q.va *= 2.5;
      q.vf *= 2;
      garden.X.push(q);
    }
    startPetals();
  }

  /* the garland: one long thread, jasmine with a rose every so often */
  function layGarland() {
    const y = scrollY,
      top = (e) => e.getBoundingClientRect().top + y,
      [h, m] = portraits,
      W = garden.w,
      tall = W / garden.h < 0.8,
      z = (garden.z = tall ? clamp(W * 0.06, 21, 34) : clamp(W * 0.026, 30, 42)),
      xr = tall ? W - z * 0.42 : (W * 7) / 12,
      xl = tall ? z * 0.42 : (W * 5) / 12,
      a = top(h),
      b = top(m),
      g1 = parseFloat(getComputedStyle(h).paddingTop) || garden.h * 0.2,
      ez = (t) => t * t * (3 - 2 * t);
    let P = [];
    const go = (x0, y0, x1, y1) => {
        for (let i = P.length ? 1 : 0; i <= 60; i++) {
          const t = i / 60;
          P.push([x0 + (x1 - x0) * ez(t), y0 + (y1 - y0) * t]);
        }
      },
      sag = (x0, y0, x1, y1, d) => {
        for (let i = P.length ? 1 : 0; i <= 60; i++) {
          const t = i / 60;
          P.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + d * 4 * t * (1 - t)]);
        }
      };
    const string = (side) => {
        const N = [];
        let s = 0,
          nxt = 0,
          k = 0,
          hi = -1e9;
        const gap = z * 0.54;
        for (let i = 1; i < P.length; i++) {
          const [x0, y0] = P[i - 1],
            [x1, y1] = P[i],
            d = Math.hypot(x1 - x0, y1 - y0);
          while (nxt <= s + d && d > 0) {
            const t = (nxt - s) / d,
              r = k % 11 === 5,
              q = k * 2.399,
              n = {
                x: x0 + (x1 - x0) * t,
                y: y0 + (y1 - y0) * t,
                a: Math.atan2(y1 - y0, x1 - x0),
                c: r ? 6 + (((k / 11) | 0) % 3) : k % 6,
                r,
                t: reducedMotion ? 1 : 0,
                dx: Math.cos(q) * 110,
                dy: Math.sin(q) * 80 - 30,
                da: Math.sin(q * 3) * 2.6,
              };
            hi = Math.max(hi + gap * 0.3, side ? n.x : n.y);
            n.at = hi;
            N.push(n);
            k++;
            nxt += gap * (r ? 1.3 : 1);
          }
          s += d;
        }
        P = [];
        return N;
      },
      end = (N) => {
        const e = N[N.length - 1];
        if (e) {
          e.r = true;
          e.c = 6;
          e.big = 1.5;
        }
        return N;
      };
    const L = (garden.L = []),
      wt = top(weekSection),
      ty =
        weekSection.querySelector('.frame').getBoundingClientRect().top -
        weekSection.querySelector('.pin').getBoundingClientRect().top -
        z * 0.1;
    go(tall ? -z : xr, a + (tall ? g1 * 0.1 : -z), xr, a + g1 * (tall ? 0.95 : 1));
    go(xr, a + g1, xr, b);
    go(xr, b, xl, b + g1);
    if (tall) go(xl, b + g1, xl, wt + ty * 0.8);
    else {
      go(xl, b + g1, xl, wt - garden.h * 0.55);
      go(xl, wt - garden.h * 0.55, W * 0.035, wt - garden.h * 0.08);
      go(W * 0.035, wt - garden.h * 0.08, W * 0.035, wt + ty * 0.9);
    }
    L.push({
      N: string(),
      page: true,
    });
    if (!reducedMotion) {
      const e = days.map((d) => [d.offsetLeft, d.offsetLeft + d.offsetWidth]);
      P.push([-z, ty * 0.8]);
      let x = e[0][0];
      sag(-z, ty * 0.8, x, ty, 0);
      e.forEach(([x0, x1], i) => {
        sag(x0, ty, x1, ty, z * 1.05);
        if (e[i + 1]) sag(x1, ty, e[i + 1][0], ty, z * 0.3);
      });
      const X = e[e.length - 1][1];
      go(X, ty, X, ty + garden.h * 0.12);
      L.push({
        N: end(string(true)),
        strip: true,
      });
    }
    const c = top(cameraSection),
      x1 = tall ? W - z * 0.8 : W * 0.94,
      y0 = c + garden.h * 0.03;
    sag(-z, y0 - garden.h * 0.02, x1, y0, garden.h * (tall ? 0.13 : 0.1));
    go(x1, y0, x1, y0 + garden.h * 0.14);
    L.push({
      N: end(string()),
      page: true,
    });
  }
  function bakeBeads() {
    // every bead of the garland is baked once, so a frame only copies small pictures
    garden.C = [];
    const u = 132;
    for (let i = 0; i < 9; i++) {
      const c = document.createElement('canvas');
      c.width = c.height = u;
      const g = c.getContext('2d');
      g.shadowColor = 'rgba(10,1,4,.55)';
      g.shadowBlur = 7;
      g.shadowOffsetY = 3;
      if (i < 6) {
        drawSprite(g, ['m1', 'm0', 'm2'][i % 3], u * 0.5, u * 0.33, 62, 62, i * 1.7);
        drawSprite(g, ['m0', 'm1', 'm1'][i % 3], u * 0.5, u * 0.67, 62, 62, i * 2.3 + 1);
      } else {
        drawSprite(g, 'l' + (i - 6), u * 0.5, u * 0.2, 64, 64, i);
        drawSprite(g, 'l' + ((i - 5) % 3), u * 0.5, u * 0.8, 64, 64, i + 2);
        drawSprite(g, 'r' + (i - 6), u * 0.5, u * 0.5, 84, 84, i);
      }
      garden.C.push(c);
    }
  }
  function findKeepClear() {
    // faces and words stay clear: petals melt away as they come near
    const K = (garden.keep = []),
      add = (x0, y0, x1, y1, face) => {
        if (y1 > -60 && y0 < garden.h + 60) K.push([x0, y0, x1, y1, face]);
      },
      box = (e, m = 0) => {
        const r = e.getBoundingClientRect();
        if (r.width) add(r.left - m, r.top - m, r.right + m, r.bottom + m);
      };
    const r = stage.getBoundingClientRect();
    if (r.bottom > 0 && currentView) {
      const z = (stageW / currentView[2]) * (1.09 - 0.09 * state.o);
      if (state.o > 0.1)
        for (const [x, y] of [
          [1400, 1160],
          [2180, 1610],
        ]) {
          const X = stageW / 2 + (x - currentView[0]) * z,
            Y = r.top + stageH / 2 + (y - currentView[1]) * z,
            R = 340 * z;
          add(X - R, Y - R * 1.05, X + R, Y + R, true);
        }
      if (state.p < 0.05) {
        box($('n1'));
        box($('n2'));
      }
      lines.forEach((e) => +e.style.opacity > 0.1 && box(e, -8));
    }
    portraits.forEach((e, i) => {
      const f = e.F;
      if (f && f.top < garden.h && f.bottom > 0) {
        add(f.x - f.r * 1.15, f.y - f.r * 2, f.x + f.r * 1.3, f.y + f.r * 1.15, true);
        box(e.T);
      }
    });
    const wr = weekSection.getBoundingClientRect();
    if (wr.top < garden.h && wr.bottom > 0) {
      box($('weekh'));
      days.forEach((d) => box(d.lastElementChild));
    }
    const mr = metSection.getBoundingClientRect();
    if (mr.top < garden.h && mr.bottom > 0) {
      box($('metsay').firstElementChild);
      box(metLines[0].parentElement);
    }
    const ir = inviteSection.getBoundingClientRect();
    if (ir.top < garden.h && ir.bottom > 0 && !inviteSection.classList.contains('wishing')) {
      box($('letter'), -16);
      box($('wishes'));
    }
    const c = cameraSection.getBoundingClientRect();
    if (c.top < garden.h && c.bottom > 0) {
      box($('camh'));
      box($('view'), -10);
      box($('say'));
    }
    if (endSection.getBoundingClientRect().top < garden.h * 0.2) box($('next'));
    if (!soundButton.hidden) {
      const [x0, y0, x1, y1] = (garden.sr ||= ((r) => [r.left, r.top, r.right, r.bottom])(
          soundButton.getBoundingClientRect(),
        )),
        hit = K.some((q) => !q[4] && q[0] < x1 && q[2] > x0 && q[1] < y1 && q[3] > y0);
      if (hit !== garden.hit) {
        garden.hit = hit;
        soundButton.classList.toggle('off', hit);
      }
    }
  }
  const clearance = (x, y, m) => {
    let a = 1;
    for (const [x0, y0, x1, y1] of garden.keep) {
      const dx = Math.max(x0 - x, 0, x - x1),
        dy = Math.max(y0 - y, 0, y - y1);
      a = Math.min(a, smooth(Math.hypot(dx, dy) - m, 0, 38));
      if (!a) break;
    }
    return a;
  };
  /* drift, sway, wind and the pointer's push; petals that leave one edge come back at the other */
  function movePetal(q, dt, ds, T) {
    if (q.near) q.x += Math.sin(T * 0.4 + q.p) * 6 * dt;
    q.vx *= Math.exp(-dt * 1.5);
    q.vy *= Math.exp(-dt * 1.7);
    const sw = Math.abs(garden.wind),
      e = Math.hypot(q.x - garden.px, q.y - garden.py);
    if (e < 130) {
      const f = (1 - e / 130) * dt * 9;
      q.vx += garden.vx * f * 0.5 + (q.x - garden.px) * f * 0.6;
      q.vy += garden.vy * f * 0.5 + (q.y - garden.py) * f * 0.6;
      q.va += garden.vx * f * 0.003;
    }
    q.x +=
      (q.vx +
        Math.sin(T * 0.8 + q.p) * (q.near ? 6 : 17) +
        Math.sin(T * 2.1 + q.p * 2 + q.y * 0.012) * Math.min(130, sw * 0.13) * (q.near ? 0.3 : 1)) *
      dt;
    q.y += (q.vy + q.fall) * dt - ds * q.par;
    q.a += (q.va + Math.sign(q.va) * Math.min(5, sw * 0.0035)) * dt;
    q.f += (q.vf + Math.min(5, sw * 0.003)) * dt;
    q.va = clamp(q.va, -4, 4);
    const m = q.s * 0.7;
    if (q.once) return q.y < garden.h + m && q.y > -garden.h;
    if (q.y > garden.h + m) q.y = -m;
    else if (q.y < -m) q.y = garden.h + m;
    if (!q.near) {
      if (q.x > garden.w + m) q.x = -m;
      else if (q.x < -m) q.x = garden.w + m;
    }
    return true;
  }
  function drawPetal(q) {
    const a = clearance(q.x, q.y, q.near ? q.s * 0.34 : q.s * 0.3);
    if (a < 0.02) return;
    const c = q.flat || q.near ? 0.86 + 0.14 * Math.cos(q.f) : Math.cos(q.f),
      w = q.s * Math.max(0.16, Math.abs(c)) * (c < 0 ? -1 : 1);
    petalCtx.globalAlpha = a * (q.near ? 0.92 : 1);
    drawSprite(petalCtx, q.n, q.x, q.y, w, q.s, q.a);
  }
  function drawGarland(dt, T) {
    // flowers fly in from the air and take their place on the thread
    if (!garden.C) return;
    const z = garden.z,
      D = [];
    petalCtx.globalAlpha = 0.55;
    petalCtx.strokeStyle = '#ffe2b4';
    petalCtx.lineWidth = 1;
    petalCtx.beginPath();
    for (const { N, strip } of garden.L) {
      let ox = 0,
        oy = garden.y,
        head = garden.y + garden.h * 0.74,
        lo = garden.y - z * 2 - garden.h * 0.1,
        hi = garden.y + garden.h * 1.3;
      if (strip) {
        const r = weekSection.firstElementChild.getBoundingClientRect();
        if (r.bottom < 0 || r.top > garden.h) continue;
        ox = dayScroll;
        oy = -r.top;
        head = r.top > garden.h * 0.3 ? -1e9 : dayScroll + garden.w * 0.9;
        lo = dayScroll - z * 4;
        hi = dayScroll + garden.w + z * 4;
      }
      if (!N.length || N[N.length - 1].at < lo || N[0].at > hi) continue;
      let i = 0,
        open = false;
      while (i < N.length && N[i].at < lo) {
        N[i].t = 1;
        i++;
      }
      for (; i < N.length; i++) {
        const n = N[i];
        if (n.at > hi) break;
        n.t = reducedMotion ? 1 : clamp(n.t + (head > n.at ? dt * 2.1 : -dt * 3));
        const w = reducedMotion
          ? 0
          : Math.sin(T * 1.1 + (strip ? n.x : n.y) * 0.011) * 2.2 -
            clamp(garden.wind * 0.006, -9, 9) * Math.sin(n.y * 0.006 + n.x * 0.004 + T);
        let x = n.x - ox + (strip ? 0 : w),
          y = n.y - oy + (strip ? w : 0);
        if (y < -z * 2 || y > garden.h + z * 2 || x < -z * 2 || x > garden.w + z * 2) {
          open = false;
          continue;
        }
        const e = Math.hypot(x - garden.px, y - garden.py);
        if (e < 90) {
          const f = (1 - e / 90) ** 2 * 16;
          x += ((x - garden.px) / (e + 8)) * f;
          y += ((y - garden.py) / (e + 8)) * f;
        }
        if (n.at < head + 40) {
          open ? petalCtx.lineTo(x, y) : petalCtx.moveTo(x, y);
          open = true;
        }
        if (n.t > 0.01) D.push([n, x, y]);
      }
    }
    petalCtx.stroke();
    petalCtx.globalAlpha = 1;
    for (const roses of [false, true])
      for (const [n, x, y] of D) {
        if (n.r !== roses) continue;
        const e = overshoot(n.t),
          o = 1 - e,
          s = z * (n.r ? 2.05 * (n.big || 1) : 1.95) * (0.35 + 0.65 * e);
        petalCtx.globalAlpha = smooth(n.t, 0, 0.3);
        petalCtx.setTransform(garden.k, 0, 0, garden.k, (x + n.dx * o) * garden.k, (y + n.dy * o) * garden.k);
        petalCtx.rotate(n.a + n.da * o);
        petalCtx.drawImage(garden.C[n.c], -s / 2, -s / 2, s, s);
      }
    petalCtx.setTransform(garden.k, 0, 0, garden.k, 0, 0);
    petalCtx.globalAlpha = 1;
  }
  function drawRings(T) {
    // his and hers roll in along a gold thread and lock together
    const r = endSection.getBoundingClientRect();
    if (!garden.rings || r.top > garden.h * 0.6) return;
    const h = innerHeight,
      p = reducedMotion ? 1 : clamp(-r.top / Math.max(1, r.height - h)),
      t = reducedMotion ? 1 : smooth(p, 0.04, 0.62),
      u = $('spot').getBoundingClientRect(),
      s = u.height,
      y = u.top + s / 2,
      cx0 = garden.w / 2,
      gap = s * 0.3,
      far = garden.w / 2 + s;
    const x1 = cx0 - gap - (1 - t) * far,
      x2 = cx0 + gap + (1 - t) * far,
      turn = (d) => ((Math.round(d / (s * 0.46) / ((Math.PI * 2) / 288)) % 12) + 12) % 12,
      S0 = 280,
      one = (row, x, f) =>
        petalCtx.drawImage(
          garden.rings,
          (f % 6) * S0,
          (row * 2 + ((f / 6) | 0)) * S0,
          S0,
          S0,
          x - s / 2,
          y - s / 2,
          s,
          s,
        ),
      f1 = turn(-(1 - t) * far),
      f2 = turn((1 - t) * far);
    if (p <= 0 && !reducedMotion) return;
    const lw = Math.min(garden.w * 0.84, 460) * smooth(p, 0, 0.3),
      g = petalCtx.createLinearGradient(cx0 - lw / 2, 0, cx0 + lw / 2, 0);
    g.addColorStop(0, 'rgba(240,192,105,0)');
    g.addColorStop(0.5, 'rgba(255,220,150,.9)');
    g.addColorStop(1, 'rgba(240,192,105,0)');
    petalCtx.fillStyle = g;
    petalCtx.fillRect(cx0 - lw / 2, y + s * 0.475, lw, 1);
    one(0, x1, f1);
    one(1, x2, f2);
    if (x2 - x1 < s * 0.9) {
      petalCtx.save();
      petalCtx.beginPath();
      petalCtx.rect(cx0 - s * 0.3, y, s * 0.6, s * 0.5);
      petalCtx.clip();
      one(0, x1, f1);
      petalCtx.restore();
    }
    const met = t > 0.985;
    if (met && !garden.met && !reducedMotion) {
      garden.spring = T;
      throwPetals(16, cx0, y);
    }
    garden.met = met;
    const b = reducedMotion ? 0 : clamp(1 - (T - garden.spring) / 1.4);
    if (met && b > 0) {
      petalCtx.globalCompositeOperation = 'lighter';
      const q = s * (1.1 * Math.sin(b * Math.PI));
      petalCtx.globalAlpha = Math.sin(b * Math.PI);
      petalCtx.drawImage(sparkle, cx0 - q / 2, y - s * 0.36 - q / 2, q, q);
      petalCtx.globalCompositeOperation = 'source-over';
      petalCtx.globalAlpha = 1;
    }
  }
  function resizePetals() {
    garden.w = innerWidth;
    garden.h = innerHeight;
    garden.sr = null;
    garden.k = Math.min(devicePixelRatio || 1, garden.low ? 1.25 : garden.w < 700 ? 2 : 1.5);
    const w = Math.round(garden.w * garden.k),
      h = Math.round(garden.h * garden.k),
      wide = garden.sw !== garden.w;
    if (petalCanvas.width !== w || petalCanvas.height !== h) {
      petalCanvas.width = w;
      petalCanvas.height = h;
      petalCanvas.style.width = garden.w + 'px';
      petalCanvas.style.height = garden.h + 'px';
    }
    if (wide || !garden.P.length) sowPetals();
    garden.sw = garden.w;
    if (!document.documentElement.classList.contains('gate')) layGarland();
    startPetals();
  }
  function petalFrame(t) {
    const dt = Math.min(0.034, (t - garden.last) / 1000 || 0.016),
      T = t / 1000,
      y = scrollY,
      ds = clamp(y - garden.y, -160, 160);
    if (state.open && !document.hidden) {
      garden.slow += ((t - garden.last > 26 ? 1 : 0) - garden.slow) * 0.012;
      if (garden.slow > 0.55 && garden.low < 2) {
        garden.low++;
        garden.slow = 0;
        sowPetals();
        resizePetals();
      }
    }
    garden.last = t;
    garden.y = y;
    garden.wind += (ds / Math.max(dt, 0.008) - garden.wind) * (1 - Math.exp(-dt * 7));
    garden.vx *= Math.exp(-dt * 6);
    garden.vy *= Math.exp(-dt * 6);
    findKeepClear();
    petalCtx.setTransform(garden.k, 0, 0, garden.k, 0, 0);
    petalCtx.globalAlpha = 1;
    petalCtx.clearRect(0, 0, garden.w, garden.h);
    for (const q of garden.P)
      if (!q.near) {
        movePetal(q, dt, ds, T);
        drawPetal(q);
      }
    petalCtx.globalAlpha = 1;
    drawGarland(dt, T);
    drawRings(T);
    if (garden.W.length) moveWishes(dt, T);
    if (garden.F.length) moveGoldDust(dt);
    garden.X = garden.X.filter((q) => {
      const on = movePetal(q, dt, ds, T);
      drawPetal(q);
      return on;
    });
    for (const q of garden.P)
      if (q.near) {
        movePetal(q, dt, ds, T);
        drawPetal(q);
      }
    petalCtx.globalAlpha = 1;
    if (!document.hidden && !reducedMotion) requestAnimationFrame(petalFrame);
    else garden.run = false;
  }
  function startPetals() {
    if (!garden.run && garden.im) {
      garden.run = true;
      garden.last = performance.now();
      garden.y = scrollY;
      requestAnimationFrame(petalFrame);
    }
  }
  const pointerMoved = (x, y) => {
      if (garden.px > -900) {
        garden.vx = clamp(garden.vx + (x - garden.px) * 9, -900, 900);
        garden.vy = clamp(garden.vy + (y - garden.py) * 9, -900, 900);
      }
      garden.px = x;
      garden.py = y;
    },
    pointerLeft = () => {
      garden.px = garden.py = -999;
    };
  addEventListener('pointermove', (e) => pointerMoved(e.clientX, e.clientY), {
    passive: true,
  });
  addEventListener(
    'touchmove',
    (e) => {
      const t = e.touches[0];
      if (t) pointerMoved(t.clientX, t.clientY);
    },
    {
      passive: true,
    },
  );
  addEventListener('touchend', pointerLeft, {
    passive: true,
  });
  document.addEventListener('pointerleave', pointerLeft);
  document.addEventListener('visibilitychange', startPetals);
  if (reducedMotion)
    addEventListener('scroll', startPetals, {
      passive: true,
    });
  retry(() => loadImage('images/flowers.webp'))
    .then((m) => {
      garden.im = m;
      bakeBeads();
      resizePetals();
    })
    .catch(() => {});
  stage.addEventListener('click', (e) => {
    if (state.open && state.o > 0.7 && !e.target.closest('button')) throwPetals(26, e.clientX, e.clientY);
  });

  /* ---------- the week before: the scroll walks past four days ---------- */
  const weekSection = $('week'),
    dayRow = $('strip'),
    days = [...document.querySelectorAll('.day')],
    metSection = $('met'),
    metPhotos = [...document.querySelectorAll('.act')],
    metLines = [...document.querySelectorAll('#metsay p')],
    inviteSection = $('invite'),
    DAY_TINTS = [
      [44, 27, 4],
      [38, 15, 6],
      [36, 6, 28],
      [20, 5, 10],
    ];
  /* how far the reader is through a sticky section, 0 to 1, or null when it's nowhere near the screen */
  const pinProgress = (e, h) => {
    const r = e.getBoundingClientRect();
    return r.bottom < -h * 0.5 || r.top > h * 1.5 ? null : clamp(-r.top / Math.max(1, r.height - h));
  };
  let dayScroll = 0;
  function moveWeek(h) {
    const p = pinProgress(weekSection, h);
    if (p === null || reducedMotion) return;
    const w = innerWidth,
      t = clamp((p - 0.06) / 0.86),
      far = dayRow.scrollWidth - w;
    dayScroll = far * t;
    dayRow.style.transform = `translate3d(${-dayScroll.toFixed(1)}px,0,0)`;
    const q = t * 3,
      i = Math.min(2, q | 0),
      f = smooth(q - i, 0.15, 0.85),
      c = DAY_TINTS[i].map((v, k) => Math.round(v + (DAY_TINTS[i + 1][k] - v) * f));
    weekSection.style.setProperty('--tint', `rgb(${c})`);
    days.forEach((d) => {
      const x = (d.offsetLeft + d.offsetWidth / 2 - dayScroll) / w - 0.5;
      if (Math.abs(x) < 1.2)
        d.firstElementChild.firstElementChild.style.transform = `translate3d(${(-x * 9).toFixed(2)}%,0,0)`;
    });
  }
  /* ---------- three years earlier: each photo slides up over the last ---------- */
  function moveMet(h) {
    const p = pinProgress(metSection, h);
    if (p === null || reducedMotion) return;
    const t = p * 3.25;
    metPhotos.forEach((a, i) => {
      const o = i ? smooth(t, i - 0.42, i + 0.08) : 1;
      a.style.clipPath = i ? `inset(${((1 - o) * 100).toFixed(2)}% 0 0 0)` : 'none';
      a.style.visibility = (i && o <= 0) || (i < 2 && t > i + 1.15) ? 'hidden' : '';
      a.firstElementChild.style.transform = `scale(${(1.16 - 0.13 * clamp((t - i + 0.4) / 1.4)).toFixed(4)}) translateY(${((1 - o) * 7).toFixed(2)}%)`;
    });
    metLines.forEach((e, i) => {
      const o =
        (i ? smooth(t, i - 0.08, i + 0.2) : smooth(t, 0.02, 0.2)) *
        (i < 2 ? 1 - smooth(t, i + 0.52, i + 0.74) : 1);
      e.style.opacity = o.toFixed(3);
      e.style.transform = `translateY(${((1 - o) * 0.8).toFixed(3)}rem)`;
    });
  }
  /* ---------- the invitation: the seal breaks, two foil-stamped doors swing open, the paper arches rise ---------- */
  const cardElement = $('letter'),
    setVar = (k, v) => inviteSection.style.setProperty(k, v);
  let tiltX = 0,
    tiltY = 0;
  function openCard(h) {
    if (!garden.near && inviteSection.getBoundingClientRect().top < h * 3.5 && state.open) {
      garden.near = true;
      inviteSection.classList.add('near');
    }
    const p = reducedMotion ? 1 : pinProgress(inviteSection, h);
    if (p === null) return;
    const o = reducedMotion ? 1 : smooth(p, 0.19, 0.62),
      rise = reducedMotion ? 1 : smooth(p, 0.46, 0.72),
      f = reducedMotion ? 1 : smooth(p, 0.7, 0.84);
    setVar('--sweep', smooth(p, -0.12, 0.22).toFixed(4));
    setVar('--crack', (reducedMotion ? 1 : smooth(p, 0.125, 0.19)).toFixed(4));
    setVar('--turn', (o * 160).toFixed(2) + 'deg');
    setVar('--rise', rise.toFixed(4));
    setVar('--ink', (reducedMotion ? 1 : smooth(p, 0.3, 0.5)).toFixed(3));
    setVar('--dawn', (reducedMotion ? 1 : smooth(p, 0.24, 0.54)).toFixed(3));
    setVar('--grow', (reducedMotion ? 1 : smooth(p, 0.5, 0.72)).toFixed(4));
    setVar('--shine', (reducedMotion ? 0.4 : clamp((p - 0.4) / 0.6)).toFixed(4));
    setVar('--form', f.toFixed(3));
    tiltCard(p);
    $('wishes').inert = f < 0.8;
    if (p > 0.15 && !garden.broke) {
      garden.broke = true;
      const r = cardElement.getBoundingClientRect();
      throwGoldDust(34, r.left + r.width / 2, r.top + r.height * 0.533, r.width * 0.12);
    }
    if (p < 0.08) garden.broke = false;
    if (o > 0.8 && !garden.opened) {
      garden.opened = true;
      throwPetals(20);
    }
    if (o < 0.2) garden.opened = false;
  }
  function tiltCard(p = pinProgress(inviteSection, innerHeight)) {
    if (reducedMotion || p === null) return;
    setVar('--rx', (tiltY * -5 + (1 - smooth(p, 0, 0.5)) * 5).toFixed(2) + 'deg');
    setVar('--ry', (tiltX * 7 + Math.sin(p * 7) * 2.2).toFixed(2) + 'deg');
  }
  if (matchMedia('(hover:hover)').matches)
    inviteSection.addEventListener('pointermove', (e) => {
      tiltX = (e.clientX / innerWidth) * 2 - 1;
      tiltY = (e.clientY / innerHeight) * 2 - 1;
      tiltCard();
    });
  /* gold dust when the wax gives way */
  function throwGoldDust(n, x, y, r) {
    for (let i = 0; i < n; i++) {
      const a = random(-Math.PI, 0) + random(-0.4, 0.4),
        v = random(40, 210);
      garden.F.push([
        x + random(-0.2, 0.2) * r,
        y + random(-1, 1) * r,
        Math.cos(a) * v,
        Math.sin(a) * v,
        random(0.8, 2.6),
        random(0.9, 1.7),
        0,
        random(0, 6),
      ]);
    }
    startPetals();
  }
  function moveGoldDust(dt) {
    for (const f of garden.F) {
      f[6] += dt;
      f[3] += 330 * dt;
      f[2] *= 1 - 1.4 * dt;
      f[0] += f[2] * dt;
      f[1] += f[3] * dt;
      const k = Math.abs(Math.cos(f[6] * 9 + f[7]));
      petalCtx.globalAlpha = clamp((f[5] - f[6]) * 2.5);
      petalCtx.fillStyle = k > 0.7 ? '#fff0c4' : k > 0.35 ? '#e9b658' : '#9a6420';
      petalCtx.fillRect(f[0] - f[4] / 2, f[1] - (f[4] * k) / 2, f[4], f[4] * (0.3 + k));
    }
    garden.F = garden.F.filter((f) => f[6] < f[5]);
    petalCtx.globalAlpha = 1;
  }
  /* a wish becomes a line of light words that floats away among the petals. It is kept only on this device */
  const WISHES_KEY = 'anika-dev-wishes',
    savedWishes = () => {
      try {
        return JSON.parse(localStorage.getItem(WISHES_KEY) || '[]')
          .filter((t) => typeof t === 'string')
          .slice(-4);
      } catch (e) {
        return [];
      }
    };
  function launchWish(text, y, late = 0) {
    garden.W.push({
      text,
      x: innerWidth / 2 + random(-0.06, 0.06) * innerWidth,
      y,
      t: -late,
      p: random(0, 6),
      top: cardElement.parentElement.getBoundingClientRect().top,
    });
    startPetals();
  }
  let dimTimer = 0;
  $('wishes').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = $('wish'),
      t = f.value.replace(/\s+/g, ' ').trim().slice(0, 48);
    if (!t) {
      f.focus();
      return;
    }
    const last = savedWishes()
      .filter((k) => k !== t)
      .pop();
    try {
      localStorage.setItem(WISHES_KEY, JSON.stringify([...savedWishes(), t]));
    } catch (x) {}
    f.value = '';
    f.blur();
    $('wished').textContent = WORDS.invite.done;
    if (reducedMotion) return;
    const r = $('wishes').getBoundingClientRect();
    launchWish(t, r.top);
    if (last) launchWish(last, r.top, 2.4);
    throwPetals(26, innerWidth / 2, r.top);
    inviteSection.classList.add('wishing');
    clearTimeout(dimTimer);
    dimTimer = setTimeout(() => inviteSection.classList.remove('wishing'), 14000);
  });
  function moveWishes(dt, T) {
    // a wish moves with the card, and is gone once the card is off the screen
    const top = cardElement.parentElement.getBoundingClientRect().top,
      s = Math.min(34, garden.w * 0.068);
    for (const w of garden.W) {
      w.y += top - w.top;
      w.top = top;
      if (Math.abs(top) > garden.h * 0.75) {
        w.y = -1;
        w.done = true;
        continue;
      }
      w.t += dt;
      if (w.t < 0) continue;
      w.y -= (58 + 14 * Math.sin(w.t * 0.8)) * dt * (garden.h / 760);
      const a = Math.min(smooth(w.t, 0, 0.7), smooth(w.y, garden.h * 0.02, garden.h * 0.2));
      w.done = w.y < 0;
      petalCtx.save();
      petalCtx.translate(w.x + Math.sin(w.t * 0.9 + w.p) * 12, w.y);
      petalCtx.rotate(Math.sin(w.t * 0.7 + w.p) * 0.035);
      petalCtx.globalAlpha = a;
      petalCtx.font = `italic 400 ${s}px Bodoni, Georgia, serif`;
      petalCtx.textAlign = 'center';
      const m = petalCtx.measureText(w.text).width,
        k = Math.min(1, (garden.w * 0.82) / m);
      petalCtx.scale(k, k);
      petalCtx.shadowColor = 'rgba(255,190,110,.85)';
      petalCtx.shadowBlur = 16 * garden.k;
      petalCtx.fillStyle = '#fff2e2';
      petalCtx.fillText(w.text, 0, 0);
      petalCtx.shadowBlur = 0;
      for (const d of [-1, 1])
        drawSprite(
          petalCtx,
          d < 0 ? 'p4' : 'p7',
          d * (m / 2 + s * 0.8),
          -s * 0.3 + Math.sin(w.t * 1.7 + d) * 5,
          s * 0.62 * Math.cos(w.t * 1.3 + d) || 1,
          s * 0.7,
          w.t * 0.8 * d,
        );
      petalCtx.restore();
    }
    garden.W = garden.W.filter((w) => !w.done);
    petalCtx.globalAlpha = 1;
    if (!garden.W.some((w) => w.y > garden.h * 0.09)) inviteSection.classList.remove('wishing'); // the card comes back once the last wish has left it
  }
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  scrollTo(0, 0);
  addEventListener('scroll', onScroll, {
    passive: true,
  });
  addEventListener('resize', () => {
    resizeStage();
    onScroll();
    resizePetals();
  });
  if (document.fonts && document.fonts.ready)
    document.fonts.ready.then(() => {
      measureNames();
      startStage();
    });
  resizeStage();
  onScroll();
})();
