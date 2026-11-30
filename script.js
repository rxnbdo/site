(() => {
  "use strict";

  // ======== RÉGLAGES (modifiez ces valeurs pour changer la difficulté) ========
  const PV_START = 10;       // PV au départ
  const PV_NEEDED = 100;     // PV nécessaires pour ouvrir le château
  const SPEED = 88;          // vitesse du joueur (pixels par seconde)
  const SPRINT = 125;        // vitesse en courant (Maj)
  const PATROL = 38;         // vitesse des policiers en patrouille
  const SEARCH = 60;         // vitesse quand ils cherchent
  const CHASE = 72;          // vitesse quand ils vous poursuivent
  const LOOT_TIME = 1.2;     // secondes pour piller un magasin
  const START_POLICE = 6;    // policiers au début
  const MAX_POLICE = 14;     // maximum de policiers

  // ======== CONSTANTES ========
  const T = 16, W = 48, H = 42, VW = 320, VH = 192;
  const ROAD = 0, ROOF = 1, FACADE = 2, DOOR = 3, CASTLE = 4, GATE = 5, FLOOR = 6, BARREL = 7, BRAZ = 8;
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const DIRS8 = DIRS4.concat([[1, 1], [1, -1], [-1, 1], [-1, -1]]);
  const KING = { x: 24 * T, y: 2 * T + 13 };

  const TYPES = [
    { n: "Épicerie", v: 8, c: "#6b3a2a", a: "#2f9e44" },
    { n: "Bijouterie", v: 16, c: "#3b2f4f", a: "#d4af37" },
    { n: "Magasin d'électronique", v: 14, c: "#2d3b4f", a: "#3b82f6" },
    { n: "Boutique de mode", v: 11, c: "#4f2f3f", a: "#ec4899" },
    { n: "Pharmacie", v: 9, c: "#2f4f3f", a: "#22c55e" },
    { n: "Boulangerie", v: 8, c: "#5a4630", a: "#f59e0b" },
    { n: "Tabac", v: 9, c: "#3f3f2a", a: "#ef4444" },
    { n: "Magasin de jouets", v: 10, c: "#2f4a5a", a: "#a855f7" }
  ];

  // ======== ÉLÉMENTS DE LA PAGE ========
  const canvas = document.getElementById("jeu");
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  const $ = (id) => document.getElementById(id);
  const pvTxt = $("pvTxt"), pvBarre = $("pvBarre"), butinEl = $("butin"), magEl = $("magasins");
  const flicsEl = $("flics"), enduBarre = $("enduBarre"), hintEl = $("hint"), toastEl = $("toast");
  const ecran = $("ecran"), titreEl = $("titre"), texteEl = $("texte"), bouton = $("bouton");
  $("pvMax").textContent = PV_NEEDED;

  // ======== ÉTAT DU JEU ========
  const world = document.createElement("canvas");   // la ville est dessinée une fois ici
  world.width = W * T; world.height = H * T;
  const wctx = world.getContext("2d");
  const dist = new Int16Array(W * H);
  const cam = { x: 0, y: 0 };
  const keys = {};
  let map, facade, shops, fires, police, particles, player;
  let pv, butin, nbLooted, gateOpen, stamina, tired, lootProg, flowT, toastT;
  let state = "menu";
  let vignette;

  // ======== OUTILS ========
  function hash(a, b, c) {
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const r = (c, col, x, y, w, h) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const tileX = (e) => Math.floor(e.x / T);
  const tileY = (e) => Math.floor(e.y / T);

  function solidTile(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return true;
    const t = map[ty][tx];
    return t === ROOF || t === FACADE || t === DOOR || t === CASTLE || t === BARREL || t === BRAZ || (t === GATE && !gateOpen);
  }
  const solidAt = (px, py) => solidTile(Math.floor(px / T), Math.floor(py / T));
  function hit(x, y, rad) {
    return solidAt(x - rad, y - rad) || solidAt(x + rad, y - rad) || solidAt(x - rad, y + rad) || solidAt(x + rad, y + rad);
  }
  function moveEnt(e, dx, dy) {
    if (!hit(e.x + dx, e.y, 4)) e.x += dx;
    if (!hit(e.x, e.y + dy, 4)) e.y += dy;
  }
  function los(x1, y1, x2, y2) {
    const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 4);
    for (let i = 1; i < n; i++) {
      if (solidAt(x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n)) return false;
    }
    return true;
  }

  // ======== CONSTRUCTION DE LA VILLE ========
  function build() {
    map = Array.from({ length: H }, () => new Array(W).fill(ROAD));
    facade = new Array(W * H).fill(null);
    shops = []; fires = []; particles = []; police = [];
    gateOpen = false;

    // 12 blocs d'immeubles, chacun coupé en 2 magasins
    const cols = [2, 13, 24, 35], rows = [12, 22, 32];
    let n = 0;
    for (const by of rows) for (const bx of cols) {
      for (let y = by; y < by + 6; y++) for (let x = bx; x < bx + 8; x++) map[y][x] = (y === by + 5) ? FACADE : ROOF;
      for (let s = 0; s < 2; s++) {
        const seg0 = bx + s * 4, dx = seg0 + 1, fy = by + 5;
        const shop = { type: TYPES[(n * 5 + 2) % TYPES.length], seg0, tx: dx, ty: fy, x: dx * T + 8, y: fy * T + 8, looted: false };
        n++; shops.push(shop);
        for (let k = 0; k < 4; k++) facade[fy * W + seg0 + k] = shop;
        map[fy][dx] = DOOR;
      }
    }

    // le château au nord
    for (let y = 0; y <= 8; y++) for (let x = 18; x <= 29; x++) map[y][x] = CASTLE;
    for (let y = 1; y <= 7; y++) for (let x = 19; x <= 28; x++) map[y][x] = FLOOR;
    map[8][23] = map[8][24] = GATE;
    for (const [bx, by] of [[20, 3], [27, 3], [20, 6], [27, 6]]) {
      map[by][bx] = BRAZ;
      fires.push({ x: bx * T + 8, y: by * T + 8, sz: 6, seed: bx + by });
    }
    fires.push({ x: 22 * T + 8, y: 8 * T + 6, sz: 4, seed: 3 }, { x: 25 * T + 8, y: 8 * T + 6, sz: 4, seed: 8 });

    // tonneaux en feu dans les rues
    let placed = 0;
    for (let i = 0; i < 500 && placed < 22; i++) {
      const tx = Math.floor(hash(i, 1, 77) * W), ty = 10 + Math.floor(hash(i, 2, 77) * (H - 10));
      if (map[ty][tx] !== ROAD) continue;
      if (Math.abs(tx - 24) < 4 && ty > 36) continue;
      if (Math.abs(tx - 23) < 4 && ty < 13) continue;
      const libre = DIRS4.every(([a, b]) => ((map[ty + b] || [])[tx + a]) === ROAD);
      if (!libre) continue;
      map[ty][tx] = BARREL;
      fires.push({ x: tx * T + 8, y: ty * T + 6, sz: 6, seed: i });
      placed++;
    }

    wctx.clearRect(0, 0, world.width, world.height);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) drawTile(wctx, x, y);
  }

  // ======== DESSIN DES TUILES (pixel art fait avec des rectangles) ========
  function drawTile(c, tx, ty) {
    const x = tx * T, y = ty * T, t = map[ty][tx];
    if (t === ROAD || t === BARREL) roadTile(c, x, y, tx, ty);
    else if (t === ROOF) roofTile(c, x, y, tx, ty);
    else if (t === FACADE || t === DOOR) facadeTile(c, x, y, tx, ty);
    else if (t === CASTLE) castleTile(c, x, y, tx, ty);
    else if (t === GATE) gateTile(c, x, y);
    else floorTile(c, x, y, tx, ty);
    if (t === BARREL) {
      r(c, "#120c08", x + 4, y + 5, 8, 2);
      r(c, "#3b2d20", x + 4, y + 7, 8, 8);
      r(c, "#262626", x + 4, y + 9, 8, 1);
      r(c, "#262626", x + 4, y + 13, 8, 1);
    }
  }

  function roadTile(c, x, y, tx, ty) {
    r(c, ["#24252c", "#272830", "#222329"][Math.floor(hash(tx, ty, 1) * 3)], x, y, T, T);
    for (let i = 0; i < 6; i++) {
      r(c, i % 2 ? "#1a1b21" : "#33343d", x + Math.floor(hash(tx, ty, i + 2) * 15), y + Math.floor(hash(tx, ty, i + 20) * 15), i < 2 ? 2 : 1, 1);
    }
    if (hash(tx, ty, 40) > 0.9) { r(c, "#15151a", x + 3, y + 5, 9, 5); r(c, "#0d0d10", x + 5, y + 6, 5, 3); }   // trace de brûlure
    if (hash(tx, ty, 41) > 0.92) { r(c, "#5a5a62", x + 3, y + 9, 4, 3); r(c, "#44444c", x + 8, y + 7, 5, 4); r(c, "#6b4a30", x + 6, y + 11, 3, 2); } // gravats
    if (hash(tx, ty, 42) > 0.95) { r(c, "#7a7a82", x + 2, y + 2, 3, 1); r(c, "#7a7a82", x + 8, y + 12, 4, 1); }   // éclats
    const above = ty > 0 ? map[ty - 1][tx] : ROAD;
    if (above === FACADE || above === DOOR) { r(c, "#3a3a43", x, y, T, 4); r(c, "#2b2b32", x, y + 4, T, 1); }  // trottoir
  }

  function roofTile(c, x, y, tx, ty) {
    r(c, hash(tx, ty, 3) > 0.5 ? "#1d1b27" : "#201e2b", x, y, T, T);
    for (let i = 0; i < 3; i++) r(c, "#17151f", x, y + i * 5 + 3, T, 1);
    if (ty > 0 && map[ty - 1][tx] === ROAD) r(c, "#34314a", x, y, T, 2);
    if (tx > 0 && map[ty][tx - 1] === ROAD) r(c, "#2a2840", x, y, 1, T);
    if (tx < W - 1 && map[ty][tx + 1] === ROAD) r(c, "#12111a", x + T - 1, y, 1, T);
    if (hash(tx, ty, 5) > 0.93) { r(c, "#3a3850", x + 4, y + 4, 7, 6); r(c, "#14131c", x + 5, y + 5, 5, 4); }  // cheminée
    if (hash(tx, ty, 6) > 0.95) { r(c, "#0a0a0e", x + 2, y + 3, 10, 8); r(c, "#3a1208", x + 4, y + 5, 6, 4); }  // toit éventré
  }

  function facadeTile(c, x, y, tx, ty) {
    const s = facade[ty * W + tx], i = tx - s.seg0, st = s.type, lo = s.looted;
    r(c, st.c, x, y, T, T);
    for (let k = 0; k < 3; k++) r(c, "rgba(0,0,0,0.25)", x, y + 5 + k * 4, T, 1);
    for (let k = 0; k < 8; k++) r(c, (k + i) % 2 ? st.a : "#cfcac0", x + k * 2, y, 2, 4);   // auvent rayé
    r(c, "rgba(0,0,0,0.45)", x, y + 4, T, 2);
    if (i === 1) {                                    // la porte
      r(c, "#111", x + 2, y + 5, 12, 11);
      if (!lo) { r(c, "#3a2616", x + 3, y + 6, 10, 10); r(c, "#c9a227", x + 10, y + 11, 1, 2); }
      else { r(c, "#050507", x + 3, y + 6, 10, 10); r(c, "#3a2616", x + 3, y + 6, 2, 6); }
    } else {                                          // les vitrines
      r(c, "#111", x + 2, y + 7, 12, 7);
      if (!lo) {
        r(c, "#e9b949", x + 3, y + 8, 10, 5); r(c, "#fff1a8", x + 3, y + 8, 4, 1);
        if (hash(tx, ty, 8) > 0.5) { r(c, "#bbb", x + 6, y + 9, 1, 2); r(c, "#bbb", x + 7, y + 11, 2, 1); r(c, "#bbb", x + 9, y + 9, 1, 2); } // vitre fêlée
      } else {
        r(c, "#060608", x + 3, y + 8, 10, 5);
        r(c, "#9fb3c8", x + 3, y + 8, 2, 1); r(c, "#9fb3c8", x + 11, y + 12, 2, 1); r(c, "#9fb3c8", x + 7, y + 8, 1, 2);  // éclats de verre
      }
    }
    if (lo) { r(c, "rgba(0,0,0,0.35)", x, y + 4, T, 12); r(c, "rgba(0,0,0,0.6)", x + 4, y + 1, 2, 6); r(c, "rgba(0,0,0,0.6)", x + 11, y + 2, 2, 5); } // suie
  }

  function castleTile(c, x, y, tx, ty) {
    r(c, "#4a4e5c", x, y, T, T);
    for (let k = 0; k < 4; k++) {
      r(c, "#363946", x, y + k * 4 + 3, T, 1);
      r(c, "#363946", x + ((k + tx) % 2 ? 0 : 8) + 3, y + k * 4, 1, 3);
    }
    if (hash(tx, ty, 9) > 0.8) r(c, "#5a5f70", x + 3, y + 2, 4, 2);
    if (hash(tx, ty, 10) > 0.9) r(c, "#22242c", x + 6, y + 8, 4, 3);     // briques arrachées
    if (ty === 0) { r(c, "#2a2c36", x, y, T, 3); if (tx % 2) r(c, "#15151a", x, y, T, 5); }  // créneaux
    if (ty === 8) r(c, "#2a2c36", x, y + 13, T, 3);
    if (ty === 8 && (tx === 22 || tx === 25)) { r(c, "#2b1a0c", x + 7, y + 6, 2, 7); r(c, "#7a7a82", x + 6, y + 5, 4, 2); } // torche
  }

  function gateTile(c, x, y) {
    if (!gateOpen) {
      r(c, "#5a3b1f", x, y, T, T);
      for (let k = 0; k < 4; k++) r(c, "#3f2813", x + k * 4, y, 1, T);
      r(c, "#1d1d22", x, y + 4, T, 2); r(c, "#1d1d22", x, y + 11, T, 2); r(c, "#c9a227", x + 7, y + 8, 2, 2);
    } else {
      r(c, "#09080d", x, y, T, T);
      r(c, "#4a4e5c", x, y, 2, T); r(c, "#4a4e5c", x + T - 2, y, 2, T);
      r(c, "#7a1620", x + 3, y + 7, 10, 9);
    }
  }

  function floorTile(c, x, y, tx, ty) {
    r(c, (tx + ty) % 2 ? "#2d2938" : "#312d3d", x, y, T, T);
    if (hash(tx, ty, 11) > 0.85) r(c, "#25222f", x + 3, y + 4, 5, 1);
    if (tx === 23 || tx === 24) {                      // tapis rouge
      r(c, "#7a1620", x, y, T, T); r(c, "#a1202e", x + 3, y, T - 6, T);
      r(c, "#c9a227", tx === 23 ? x : x + T - 1, y, 1, T);
    }
    if (ty === 2 && (tx === 23 || tx === 24)) { r(c, "#b8860b", x, y, T, T); r(c, "#8b6508", x, y + 12, T, 4); } // estrade du roi
    if (map[ty][tx] === BRAZ) { r(c, "#2b2b2b", x + 4, y + 9, 8, 6); r(c, "#444", x + 3, y + 8, 10, 2); }
  }

  // ======== PERSONNAGES ========
  function legs(x, y, moving, t) {
    const o = moving ? Math.floor(t * 10) % 2 : 0;
    r(ctx, "#1a1a1a", x - 3, y - 2, 2, 2 + o);
    r(ctx, "#1a1a1a", x + 1, y - 2, 2, 2 + (1 - o) * (moving ? 1 : 0));
  }
  function drawPlayer(t) {
    const x = Math.round(player.x), y = Math.round(player.y);
    const bob = player.moving ? Math.round(Math.sin(t * 14)) : 0;
    r(ctx, "rgba(0,0,0,0.4)", x - 4, y - 1, 8, 3);
    legs(x, y, player.moving, t);
    r(ctx, "#c0392b", x - 3, y - 9 + bob, 6, 7);          // sweat à capuche
    r(ctx, "#d4a017", x + 2, y - 8 + bob, 3, 5);          // sac de butin
    r(ctx, "#2a2a2a", x - 2, y - 13 + bob, 4, 4);         // cagoule
    r(ctx, "#ffffff", x - 1, y - 12 + bob, 1, 1); r(ctx, "#ffffff", x + 1, y - 12 + bob, 1, 1);
  }
  function drawPolice(p, t) {
    const x = Math.round(p.x), y = Math.round(p.y);
    const bob = p.moving ? Math.round(Math.sin(t * 12 + p.seed)) : 0;
    r(ctx, "rgba(0,0,0,0.4)", x - 4, y - 1, 8, 3);
    legs(x, y, p.moving, t);
    r(ctx, "#1d3f9f", x - 3, y - 9 + bob, 6, 7);
    r(ctx, "#e0b090", x - 2, y - 12 + bob, 4, 3);
    r(ctx, "#0d1b4a", x - 3, y - 14 + bob, 6, 2);          // casquette
    r(ctx, "#fcd34d", x - 1, y - 7 + bob, 1, 1);           // badge
    r(ctx, "#000", x + 3, y - 8 + bob, 1, 5);              // matraque
    if (p.state === "chase") {
      const rouge = Math.floor(t * 6) % 2 === 0;
      r(ctx, rouge ? "#ff2d2d" : "#2d6bff", x - 3, y - 16, 3, 2);
      r(ctx, rouge ? "#2d6bff" : "#ff2d2d", x, y - 16, 3, 2);
      if (rouge) { r(ctx, "#ff3b3b", x - 1, y - 24, 2, 5); r(ctx, "#ff3b3b", x - 1, y - 18, 2, 2); }   // le "!"
    }
  }
  function drawKing() {
    const x = KING.x, y = KING.y;
    r(ctx, "rgba(0,0,0,0.4)", x - 5, y - 1, 10, 3);
    r(ctx, "#7a1620", x - 4, y - 9, 8, 9);
    r(ctx, "#e0b090", x - 2, y - 13, 4, 4);
    r(ctx, "#eeeeee", x - 2, y - 10, 4, 2);
    r(ctx, "#ffd43b", x - 3, y - 16, 6, 3);
    r(ctx, "#ffd43b", x - 3, y - 17, 1, 1); r(ctx, "#ffd43b", x, y - 17, 1, 1); r(ctx, "#ffd43b", x + 2, y - 17, 1, 1);
  }
  function drawFlame(f, t) {
    const h = Math.round(f.sz * (1.1 + 0.35 * Math.sin(t * 13 + f.seed * 3))), w = f.sz;
    const x = Math.round(f.x), y = Math.round(f.y);
    r(ctx, "#c2410c", x - Math.round(w / 2), y - h, w, h);
    r(ctx, "#fb923c", x - Math.round(w * 0.3), y - Math.round(h * 0.8), Math.max(2, Math.round(w * 0.6)), Math.round(h * 0.8));
    r(ctx, "#fde047", x - Math.round(w * 0.15), y - Math.round(h * 0.5), Math.max(1, Math.round(w * 0.3)), Math.round(h * 0.5));
  }
  function glow(sx, sy, rad, color) {
    const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
    g.addColorStop(0, color); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
  }

  // ======== POLICE : pistes et vision ========
  function computeFlow() {                 // distance de chaque case jusqu'au joueur
    dist.fill(-1);
    const start = tileY(player) * W + tileX(player);
    const q = [start]; dist[start] = 0;
    for (let i = 0; i < q.length; i++) {
      const c = q[i], cx = c % W, cy = (c / W) | 0;
      for (const [dx, dy] of DIRS4) {
        const nx = cx + dx, ny = cy + dy;
        if (solidTile(nx, ny) || dist[ny * W + nx] !== -1) continue;
        dist[ny * W + nx] = dist[c] + 1; q.push(ny * W + nx);
      }
    }
  }
  function flowNext(p) {
    const tx = tileX(p), ty = tileY(p);
    let bd = dist[ty * W + tx]; if (bd < 0) bd = 1e9;
    let best = null;
    for (const [a, b] of DIRS8) {
      const nx = tx + a, ny = ty + b;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const d = dist[ny * W + nx]; if (d < 0) continue;
      if (a && b && (solidTile(tx + a, ty) || solidTile(tx, ty + b))) continue;
      if (d < bd) { bd = d; best = { x: nx, y: ny }; }
    }
    return best;
  }
  function bfsPath(a, b) {
    if (!b || solidTile(b.x, b.y)) return [];
    const prev = new Int16Array(W * H).fill(-2);
    const q = [a.y * W + a.x]; prev[q[0]] = -1;
    for (let i = 0; i < q.length; i++) {
      const c = q[i], cx = c % W, cy = (c / W) | 0;
      if (cx === b.x && cy === b.y) break;
      for (const [dx, dy] of DIRS4) {
        const nx = cx + dx, ny = cy + dy;
        if (solidTile(nx, ny) || prev[ny * W + nx] !== -2) continue;
        prev[ny * W + nx] = c; q.push(ny * W + nx);
      }
    }
    const e = b.y * W + b.x;
    if (prev[e] === -2) return [];
    const path = [];
    for (let c = e; c !== -1; c = prev[c]) path.unshift({ x: c % W, y: (c / W) | 0 });
    path.shift();
    return path;
  }
  function randomPath(p) {
    for (let i = 0; i < 15; i++) {
      const tx = Math.max(0, Math.min(W - 1, tileX(p) + Math.floor(rnd(-14, 14))));
      const ty = Math.max(9, Math.min(H - 1, tileY(p) + Math.floor(rnd(-10, 10))));
      if (solidTile(tx, ty)) continue;
      const path = bfsPath({ x: tileX(p), y: tileY(p) }, { x: tx, y: ty });
      if (path.length) return path;
    }
    return [];
  }
  function turn(p, target, dt) {
    const d = Math.atan2(Math.sin(target - p.ang), Math.cos(target - p.ang));
    p.ang += d * Math.min(1, dt * 10);
  }
  function steer(p, ux, uy, sp, dt) {
    const d = Math.hypot(ux, uy) || 1;
    turn(p, Math.atan2(uy, ux), dt);
    moveEnt(p, ux / d * sp * dt, uy / d * sp * dt);
    p.moving = true;
  }
  function followPath(p, sp, dt) {
    const n = p.path[0];
    const dx = n.x * T + 8 - p.x, dy = n.y * T + 8 - p.y;
    if (Math.hypot(dx, dy) < 2) { p.path.shift(); return; }
    steer(p, dx, dy, sp, dt);
  }
  function canSee(p) {
    const dx = player.x - p.x, dy = player.y - p.y, d = Math.hypot(dx, dy);
    if (d > 100) return false;
    if (d > 22) {
      const diff = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - p.ang), Math.cos(Math.atan2(dy, dx) - p.ang)));
      if (diff > 0.9) return false;
    }
    return los(p.x, p.y - 4, player.x, player.y - 4);
  }
  function spawnPolice() {
    if (police.length >= MAX_POLICE) return;
    for (let i = 0; i < 80; i++) {
      const tx = Math.floor(Math.random() * W), ty = 9 + Math.floor(Math.random() * (H - 9));
      if (map[ty][tx] !== ROAD) continue;
      const x = tx * T + 8, y = ty * T + 8;
      if (Math.hypot(x - player.x, y - player.y) < 200) continue;
      police.push({ x, y, ang: rnd(0, 6.28), state: "patrol", path: [], wait: 0, last: null, moving: false, seed: Math.random() * 10 });
      return;
    }
  }
  function updatePolice(p, dt) {
    p.moving = false;
    if (canSee(p)) { p.state = "chase"; p.last = { x: tileX(player), y: tileY(player) }; }
    else if (p.state === "chase") { p.state = "search"; p.path = bfsPath({ x: tileX(p), y: tileY(p) }, p.last); p.wait = 0; }

    const rage = 1 + Math.min(nbLooted, 12) * 0.012;   // ils s'énervent au fil du pillage
    if (p.state === "chase") {
      const d = Math.hypot(player.x - p.x, player.y - p.y);
      if (d < 40 && los(p.x, p.y, player.x, player.y)) steer(p, player.x - p.x, player.y - p.y, CHASE * rage, dt);
      else { const n = flowNext(p); if (n) steer(p, n.x * T + 8 - p.x, n.y * T + 8 - p.y, CHASE * rage, dt); }
    } else if (p.state === "search") {
      if (p.path.length) followPath(p, SEARCH, dt);
      else { p.wait += dt; p.ang += dt * 2; if (p.wait > 2) { p.state = "patrol"; p.wait = 0; } }
    } else {
      if (p.path.length) followPath(p, PATROL, dt);
      else { p.wait += dt; if (p.wait > 1) { p.wait = 0; p.path = randomPath(p); } }
    }
    if (Math.hypot(player.x - p.x, player.y - p.y) < 9) finir(false);
  }

  // ======== PILLAGE ========
  function nearestShop() {
    for (const s of shops) if (Math.hypot(player.x - s.x, player.y - s.y) < 24) return s;
    return null;
  }
  function finishLoot(s) {
    const v = s.type.v;
    s.looted = true; pv += v; nbLooted++;
    butin += v * 2 + Math.floor(Math.random() * 4);
    for (let k = 0; k < 4; k++) drawTile(wctx, s.seg0 + k, s.ty);
    fires.push({ x: s.x, y: s.ty * T + 16, sz: 7, seed: s.tx }, { x: (s.seg0 + 3) * T + 8, y: s.ty * T + 3, sz: 6, seed: s.ty });
    say("+" + v + " PV — " + s.type.n + " pillé !");
    for (const p of police) {                      // le bruit attire les policiers proches
      if (p.state !== "chase" && Math.hypot(p.x - s.x, p.y - s.y) < 200) {
        p.state = "search"; p.path = bfsPath({ x: tileX(p), y: tileY(p) }, { x: s.tx, y: s.ty + 1 }); p.wait = 0;
      }
    }
    spawnPolice();
    if (pv >= PV_NEEDED && !gateOpen) {
      gateOpen = true;
      drawTile(wctx, 23, 8); drawTile(wctx, 24, 8);
      say("Les portes du château sont ouvertes ! Allez voir le roi !");
    }
  }

  // ======== BOUCLE DE JEU ========
  function say(msg) { toastEl.textContent = msg; toastEl.classList.add("on"); toastT = 3; }

  function update(dt) {
    let dx = 0, dy = 0;
    if (keys.left) dx--; if (keys.right) dx++; if (keys.up) dy--; if (keys.down) dy++;
    const moving = dx !== 0 || dy !== 0;
    const near = nearestShop();
    const looting = !!(near && !near.looted && keys.loot && !moving);

    if (looting) { lootProg += dt / LOOT_TIME; if (lootProg >= 1) { finishLoot(near); lootProg = 0; } }
    else lootProg = 0;

    const sprinting = moving && !looting && keys.shift && stamina > 0 && !tired;
    if (sprinting) { stamina -= dt * 0.45; if (stamina <= 0) { stamina = 0; tired = true; } }
    else { stamina = Math.min(1, stamina + dt * 0.25); if (tired && stamina > 0.3) tired = false; }

    player.moving = moving && !looting;
    if (player.moving) {
      const len = Math.hypot(dx, dy), sp = sprinting ? SPRINT : SPEED;
      moveEnt(player, dx / len * sp * dt, dy / len * sp * dt);
    }

    flowT -= dt;
    if (flowT <= 0) { computeFlow(); flowT = 0.15; }
    for (const p of police) updatePolice(p, dt);
    if (state !== "play") return;

    if (Math.hypot(player.x - KING.x, player.y - KING.y) < 14) { finir(true); return; }

    toastT -= dt; if (toastT <= 0) toastEl.classList.remove("on");
    hintEl.style.display = near && !near.looted ? "block" : "none";
    if (near && !near.looted) hintEl.textContent = "Maintenez E : piller (" + near.type.n + ", +" + near.type.v + " PV)";

    pvTxt.textContent = pv;
    pvBarre.style.width = Math.min(100, pv / PV_NEEDED * 100) + "%";
    pvBarre.classList.toggle("pret", gateOpen);
    butinEl.textContent = butin; magEl.textContent = nbLooted; flicsEl.textContent = police.length;
    enduBarre.style.width = stamina * 100 + "%";
  }

  function updateFx(dt, cx, cy) {
    for (const f of fires) {
      if (f.x < cx - 20 || f.x > cx + VW + 20 || f.y < cy - 20 || f.y > cy + VH + 20) continue;
      if (particles.length < 90 && Math.random() < dt * 3) {
        particles.push({ x: f.x + rnd(-3, 3), y: f.y - 6, vx: rnd(-6, 6), vy: -rnd(15, 35), life: rnd(0.6, 1.4) });
      }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  function draw(t) {
    const cx = Math.round(cam.x), cy = Math.round(cam.y);
    ctx.drawImage(world, cx, cy, VW, VH, 0, 0, VW, VH);
    ctx.save(); ctx.translate(-cx, -cy);

    for (const p of police) {                               // cônes de vision
      if (p.x < cx - 110 || p.x > cx + VW + 110 || p.y < cy - 110 || p.y > cy + VH + 110) continue;
      ctx.fillStyle = p.state === "chase" ? "rgba(255,60,60,0.16)" : p.state === "search" ? "rgba(255,170,60,0.13)" : "rgba(255,245,170,0.09)";
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 6); ctx.arc(p.x, p.y - 6, 100, p.ang - 0.9, p.ang + 0.9); ctx.closePath(); ctx.fill();
    }
    for (const f of fires) drawFlame(f, t);

    const list = [{ y: KING.y, d: drawKing }, { y: player.y, d: () => drawPlayer(t) }];
    for (const p of police) list.push({ y: p.y, d: () => drawPolice(p, t) });
    list.sort((a, b) => a.y - b.y).forEach((o) => o.d());

    for (const p of particles) {                            // braises
      ctx.globalAlpha = Math.min(1, p.life);
      r(ctx, p.life > 0.6 ? "#fde047" : "#fb923c", Math.round(p.x), Math.round(p.y), 1, 1);
    }
    ctx.globalAlpha = 1;

    if (lootProg > 0) {                                     // barre de pillage
      r(ctx, "#000", Math.round(player.x) - 9, Math.round(player.y) - 22, 18, 4);
      r(ctx, "#fca311", Math.round(player.x) - 8, Math.round(player.y) - 21, Math.round(16 * lootProg), 2);
    }
    ctx.restore();

    // nuit + lueur des incendies
    r(ctx, "rgba(8,5,18,0.5)", 0, 0, VW, VH);
    ctx.globalCompositeOperation = "lighter";
    for (const f of fires) {
      const sx = f.x - cx, sy = f.y - cy - 4;
      if (sx < -70 || sx > VW + 70 || sy < -70 || sy > VH + 70) continue;
      glow(sx, sy, 40 + f.sz * 3 + Math.sin(t * 9 + f.seed) * 3, "rgba(255,130,40,0.32)");
    }
    for (const p of police) {
      if (p.state !== "chase") continue;
      const rouge = Math.floor(t * 6) % 2 === 0;
      glow(p.x - cx, p.y - cy - 12, 26, rouge ? "rgba(255,40,40,0.28)" : "rgba(40,90,255,0.28)");
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, VW, VH);
  }

  let last = 0;
  function frame(ms) {
    const t = ms / 1000, dt = Math.min(0.05, t - last); last = t;
    if (state === "play") update(dt);
    cam.x = Math.max(0, Math.min(W * T - VW, player.x - VW / 2));
    cam.y = Math.max(0, Math.min(H * T - VH, player.y - VH / 2));
    updateFx(dt, cam.x, cam.y);
    draw(t);
    requestAnimationFrame(frame);
  }

  // ======== DÉBUT ET FIN DE PARTIE ========
  function start() {
    build();
    player = { x: 24 * T, y: 40 * T, moving: false };
    pv = PV_START; butin = 0; nbLooted = 0; stamina = 1; tired = false; lootProg = 0; flowT = 0; toastT = 0;
    for (let i = 0; i < START_POLICE; i++) spawnPolice();
    state = "play";
    ecran.classList.add("cache");
    say("Pillez des magasins pour gagner des PV !");
  }
  function finir(victoire) {
    if (state !== "play") return;
    state = victoire ? "win" : "over";
    hintEl.style.display = "none";
    titreEl.textContent = victoire ? "VOUS AVEZ PRIS LE CHÂTEAU !" : "ARRÊTÉ !";
    texteEl.textContent = (victoire
      ? "Le roi s'incline devant vous. "
      : "Un policier vous a mis la main dessus. ") +
      nbLooted + " magasins pillés, " + butin + " objets volés, " + pv + " PV.";
    bouton.textContent = "Rejouer";
    ecran.classList.remove("cache");
  }

  // ======== CLAVIER ========
  const dirs = { ArrowUp: "up", z: "up", w: "up", ArrowDown: "down", s: "down", ArrowLeft: "left", q: "left", a: "left", ArrowRight: "right", d: "right" };
  addEventListener("keydown", (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (dirs[k]) { keys[dirs[k]] = true; e.preventDefault(); }
    else if (k === "e" || k === " ") { keys.loot = true; e.preventDefault(); if (k === " " && state !== "play") start(); }
    else if (k === "Enter" && state !== "play") start();
    else if (k === "Shift") keys.shift = true;
  });
  addEventListener("keyup", (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (dirs[k]) keys[dirs[k]] = false;
    else if (k === "e" || k === " ") keys.loot = false;
    else if (k === "Shift") keys.shift = false;
  });
  addEventListener("blur", () => { for (const k in keys) keys[k] = false; });
  bouton.addEventListener("click", start);

  // ======== INITIALISATION ========
  texteEl.textContent = "La ville est en feu. Pillez les magasins (maintenez E devant la porte) pour gagner des PV. À " + PV_NEEDED +
    " PV, les portes du château s'ouvrent : allez prendre le roi. Si un policier vous touche, c'est perdu. " +
    "Déplacement : flèches ou ZQSD. Courir : Maj.";
  vignette = ctx.createRadialGradient(VW / 2, VH / 2, 60, VW / 2, VH / 2, 200);
  vignette.addColorStop(0, "rgba(0,0,0,0)"); vignette.addColorStop(1, "rgba(0,0,0,0.55)");
  build();
  player = { x: 24 * T, y: 40 * T, moving: false };
  requestAnimationFrame(frame);
})();