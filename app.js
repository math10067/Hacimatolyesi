(function () {
      'use strict';

      // Harmonious 15-layer vibrant palette for clear counting up to height 15
      const LAYER_COLORS = [
        '#3b82f6', // 1 - Blue
        '#10b981', // 2 - Emerald
        '#f59e0b', // 3 - Amber
        '#8b5cf6', // 4 - Violet
        '#ec4899', // 5 - Pink
        '#06b6d4', // 6 - Cyan
        '#f97316', // 7 - Orange
        '#84cc16', // 8 - Lime
        '#6366f1', // 9 - Indigo
        '#14b8a6', // 10 - Teal
        '#eab308', // 11 - Yellow
        '#ef4444', // 12 - Red
        '#a855f7', // 13 - Purple
        '#0ea5e9', // 14 - Sky
        '#22c55e'  // 15 - Green
      ];

      // Application State
      const state = {
        a: 4,              // Length (X: 1..15)
        b: 3,              // Width  (Z: 1..15)
        h: 3,              // Height (Y: 1..15)
        grid: null,        // Uint8Array(a * b * h)
        placedCount: 0,

        // View & Pedagogical Settings
        appTab: 'explore', // 'explore' | 'quiz'
        pointerMode: 'orbit', // 'orbit' | 'add' | 'erase'
        colorMode: 'layer',   // 'layer' | 'single' | 'axes'
        gapRatio: 0,          // 0..1.1 vertical layer separation
        sliceMaxY: 3,         // 1..h visible layers
        hideFormula: false,
        soundOn: true,

        // Camera State (Orthographic 3D Orbit)
        yaw: 0.68,
        pitch: 0.50,
        zoom: 1.0,

        // Animation State
        isPlaying: false,
        animTimer: null,
        animRaf: null,
        lastStepTime: 0,

        // Hover / Interaction State
        hoverTarget: null, // { mode: 'add'|'erase', x, y, z }
        isDragging: false,
        dragMoved: false,
        downX: 0,
        downY: 0,
        lastX: 0,
        lastY: 0,

        // Quiz State
        quizDiff: 'medium',
        quizQuestion: null, // { type, answer, hint, a, b, h, initialCount }
        quizCorrect: 0,
        quizTotal: 0,
        quizStreak: 0,
        quizAnsweredCurrent: false
      };

      // Cached shaded colors map: hex -> { top, left, right, stroke }
      const shadeCache = new Map();

      // Web Audio Context (created lazily on first gesture)
      let audioCtx = null;

      function playTick(freqBase, duration) {
        if (!state.soundOn) return;
        try {
          const AudioContextClass = window.AudioContext || window.webkitAudioContext;
          if (!AudioContextClass) return;
          if (!audioCtx) audioCtx = new AudioContextClass();
          if (audioCtx.state === 'suspended') audioCtx.resume();

          const now = audioCtx.currentTime;
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freqBase, now);
          osc.frequency.exponentialRampToValueAtTime(freqBase * 1.25, now + duration);

          gain.gain.setValueAtTime(0.055, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(now);
          osc.stop(now + duration);
        } catch (err) {
          // Ignore audio restrictions silently
        }
      }

      function hexToRgb(hex) {
        const clean = hex.replace('#', '');
        const num = parseInt(clean, 16);
        return {
          r: (num >> 16) & 255,
          g: (num >> 8) & 255,
          b: num & 255
        };
      }

      function adjustBrightness(rgb, factor) {
        const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
        return 'rgb(' + clamp(rgb.r * factor) + ',' + clamp(rgb.g * factor) + ',' + clamp(rgb.b * factor) + ')';
      }

      function getShadedColors(hex) {
        if (shadeCache.has(hex)) return shadeCache.get(hex);
        const rgb = hexToRgb(hex);
        const shaded = {
          top: adjustBrightness(rgb, 1.12),
          xFace: adjustBrightness(rgb, 0.94),
          zFace: adjustBrightness(rgb, 0.78),
          bottom: adjustBrightness(rgb, 0.65),
          stroke: adjustBrightness(rgb, 0.52)
        };
        shadeCache.set(hex, shaded);
        return shaded;
      }

      function getCubeBaseHex(x, y, z) {
        if (state.colorMode === 'single') {
          return '#3b82f6';
        }
        if (state.colorMode === 'axes') {
          if (y === 0 && z === 0) return '#2563eb'; // Length a (blue)
          if (y === 0 && x === 0) return '#059669'; // Width b (emerald)
          if (x === 0 && z === 0) return '#d97706'; // Height h (amber)
          return '#94a3b8'; // Neutral slate for remaining cubes
        }
        return LAYER_COLORS[y % LAYER_COLORS.length];
      }

      function idx(x, y, z, a, b) {
        return (y * b + z) * a + x;
      }

      function recountPlaced() {
        let c = 0;
        const g = state.grid;
        for (let i = 0; i < g.length; i++) {
          if (g[i]) c++;
        }
        state.placedCount = c;
      }

      function initGrid(a, b, h, preserveExisting) {
        const nextGrid = new Uint8Array(a * b * h);
        if (preserveExisting && state.grid) {
          const minA = Math.min(a, state.a);
          const minB = Math.min(b, state.b);
          const minH = Math.min(h, state.h);
          for (let y = 0; y < minH; y++) {
            for (let z = 0; z < minB; z++) {
              for (let x = 0; x < minA; x++) {
                if (state.grid[idx(x, y, z, state.a, state.b)]) {
                  nextGrid[idx(x, y, z, a, b)] = 1;
                }
              }
            }
          }
        }
        state.a = a;
        state.b = b;
        state.h = h;
        state.grid = nextGrid;
        state.sliceMaxY = h;
        recountPlaced();
      }

      function setDimensions(newA, newB, newH, preserve) {
        stopFillAnimation();
        const a = Math.max(1, Math.min(15, Math.round(newA || 1)));
        const b = Math.max(1, Math.min(15, Math.round(newB || 1)));
        const h = Math.max(1, Math.min(15, Math.round(newH || 1)));
        initGrid(a, b, h, preserve);
        state.hoverTarget = null;
        syncControlsFromState();
        renderAll();
      }

      // Ordered filling helpers (bottom-to-top y, back-to-front z, left-to-right x)
      function addNCubesOrdered(count) {
        let added = 0;
        const { a, b, h, grid } = state;
        outer:
        for (let y = 0; y < h; y++) {
          for (let z = 0; z < b; z++) {
            for (let x = 0; x < a; x++) {
              const i = idx(x, y, z, a, b);
              if (grid[i] === 0) {
                grid[i] = 1;
                added++;
                if (added >= count) break outer;
              }
            }
          }
        }
        if (added > 0) {
          state.placedCount += added;
          state.sliceMaxY = state.h;
          const pitchRatio = state.placedCount / (a * b * h);
          playTick(300 + pitchRatio * 340, 0.05);
        }
        return added;
      }

      function removeNCubesOrdered(count) {
        let removed = 0;
        const { a, b, h, grid } = state;
        outer:
        for (let y = h - 1; y >= 0; y--) {
          for (let z = b - 1; z >= 0; z--) {
            for (let x = a - 1; x >= 0; x--) {
              const i = idx(x, y, z, a, b);
              if (grid[i] === 1) {
                grid[i] = 0;
                removed++;
                if (removed >= count) break outer;
              }
            }
          }
        }
        if (removed > 0) {
          state.placedCount -= removed;
          playTick(240, 0.045);
        }
        return removed;
      }

      function addNextRow() {
        stopFillAnimation();
        const { a, b, h, grid } = state;
        // Find the first incomplete row (y, z) and fill it completely
        for (let y = 0; y < h; y++) {
          for (let z = 0; z < b; z++) {
            let rowMissing = 0;
            for (let x = 0; x < a; x++) {
              if (grid[idx(x, y, z, a, b)] === 0) rowMissing++;
            }
            if (rowMissing > 0) {
              for (let x = 0; x < a; x++) {
                grid[idx(x, y, z, a, b)] = 1;
              }
              recountPlaced();
              state.sliceMaxY = state.h;
              playTick(420, 0.06);
              syncControlsFromState();
              renderAll();
              return;
            }
          }
        }
      }

      function addNextLayer() {
        stopFillAnimation();
        const { a, b, h, grid } = state;
        for (let y = 0; y < h; y++) {
          let layerMissing = 0;
          for (let z = 0; z < b; z++) {
            for (let x = 0; x < a; x++) {
              if (grid[idx(x, y, z, a, b)] === 0) layerMissing++;
            }
          }
          if (layerMissing > 0) {
            for (let z = 0; z < b; z++) {
              for (let x = 0; x < a; x++) {
                grid[idx(x, y, z, a, b)] = 1;
              }
            }
            recountPlaced();
            state.sliceMaxY = state.h;
            playTick(360 + (y + 1) * 32, 0.08);
            syncControlsFromState();
            renderAll();
            return true;
          }
        }
        return false;
      }

      function removeTopLayer() {
        stopFillAnimation();
        const { a, b, h, grid } = state;
        for (let y = h - 1; y >= 0; y--) {
          let layerHasAny = false;
          for (let z = 0; z < b; z++) {
            for (let x = 0; x < a; x++) {
              if (grid[idx(x, y, z, a, b)] === 1) {
                layerHasAny = true;
                grid[idx(x, y, z, a, b)] = 0;
              }
            }
          }
          if (layerHasAny) {
            recountPlaced();
            playTick(220, 0.06);
            syncControlsFromState();
            renderAll();
            return;
          }
        }
      }

      function setEdgeGuideCubes() {
        stopFillAnimation();
        const { a, b, h, grid } = state;
        grid.fill(0);
        for (let x = 0; x < a; x++) grid[idx(x, 0, 0, a, b)] = 1;
        for (let z = 0; z < b; z++) grid[idx(0, 0, z, a, b)] = 1;
        for (let y = 0; y < h; y++) grid[idx(0, y, 0, a, b)] = 1;
        recountPlaced();
        state.sliceMaxY = state.h;
        state.colorMode = 'axes';
        playTick(480, 0.07);
        syncControlsFromState();
        renderAll();
      }

      function fillAllInstant() {
        stopFillAnimation();
        state.grid.fill(1);
        state.placedCount = state.a * state.b * state.h;
        state.sliceMaxY = state.h;
        playTick(580, 0.09);
        syncControlsFromState();
        renderAll();
      }

      function clearAllInstant() {
        stopFillAnimation();
        state.grid.fill(0);
        state.placedCount = 0;
        playTick(200, 0.06);
        syncControlsFromState();
        renderAll();
      }

      // Animated Counting Fill
      function stopFillAnimation() {
        state.isPlaying = false;
        if (state.animRaf) {
          cancelAnimationFrame(state.animRaf);
          state.animRaf = null;
        }
        updatePlayButtonUI();
      }

      function startFillAnimation() {
        const total = state.a * state.b * state.h;
        if (state.placedCount >= total) {
          // If already full, clear first so teacher can replay the counting animation seamlessly
          state.grid.fill(0);
          state.placedCount = 0;
        }
        state.sliceMaxY = state.h;
        state.isPlaying = true;
        state.lastStepTime = performance.now();
        updatePlayButtonUI();

        function step(now) {
          if (!state.isPlaying) return;
          const speedMode = document.getElementById('selectSpeed').value;
          const cap = state.a * state.b * state.h;

          if (speedMode === 'single') {
            if (now - state.lastStepTime >= 115) {
              state.lastStepTime = now;
              addNCubesOrdered(1);
              syncControlsFromState();
              renderAll();
            }
          } else if (speedMode === 'medium') {
            if (now - state.lastStepTime >= 28) {
              state.lastStepTime = now;
              addNCubesOrdered(1);
              syncControlsFromState();
              renderAll();
            }
          } else if (speedMode === 'layer') {
            if (now - state.lastStepTime >= 420) {
              state.lastStepTime = now;
              addNextLayer();
              // addNextLayer stops animation, so restore flag if still incomplete
              if (state.placedCount < cap) {
                state.isPlaying = true;
                updatePlayButtonUI();
              }
            }
          } else {
            // 'smart' adaptive speed: smooth for both 24 cubes and 1728 / 3375 cubes
            const batch = Math.max(1, Math.ceil(cap / 150));
            if (now - state.lastStepTime >= 22) {
              state.lastStepTime = now;
              addNCubesOrdered(batch);
              syncControlsFromState();
              renderAll();
            }
          }

          if (state.placedCount >= cap) {
            stopFillAnimation();
            playTick(660, 0.12);
            renderAll();
            return;
          }
          state.animRaf = requestAnimationFrame(step);
        }

        state.animRaf = requestAnimationFrame(step);
      }

      function updatePlayButtonUI() {
        const btn = document.getElementById('btnPlayFill');
        if (state.isPlaying) {
          btn.textContent = '⏸ Saymayı Duraklat';
          btn.classList.add('playing');
        } else {
          btn.textContent = '▶ Sayarak Doldur';
          btn.classList.remove('playing');
        }
      }

      // =========================================================================
      // 3D Orthographic Projection & Exact Painter's Culling Engine
      // =========================================================================
      const canvas = document.getElementById('prismCanvas');
      const ctx = canvas.getContext('2d');

      // Visible cube faces stored during last draw for front-to-back exact hit-testing
      // Each item: { pts: [[x0,y0],[x1,y1],[x2,y2],[x3,y3]], x, y, z, nx, ny, nz }
      let hitFaces = [];
      let currentProj = null;

      function computeProjection(width, height) {
        const { a, b, h, gapRatio, yaw, pitch, zoom } = state;
        const gapY = gapRatio * 0.65;
        const effH = h + (h - 1) * gapY;

        const cx = a / 2;
        const cy = effH / 2;
        const cz = b / 2;

        const cosYaw = Math.cos(yaw);
        const sinYaw = Math.sin(yaw);
        const cosPitch = Math.cos(pitch);
        const sinPitch = Math.sin(pitch);

        // Eye vector from prism center toward camera
        const vx = cosPitch * sinYaw;
        const vy = sinPitch;
        const vz = cosPitch * cosYaw;

        // Orthonormal screen basis (R = right, U = up)
        const Rx = cosYaw, Ry = 0, Rz = -sinYaw;
        const Ux = -sinPitch * sinYaw, Uy = cosPitch, Uz = -sinPitch * cosYaw;

        // Compute bounding box at unit scale to auto-fit any prism (1x1x1 to 15x15x15)
        let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
        const cornersX = [0, a];
        const cornersY = [0, effH];
        const cornersZ = [0, b];
        for (let ix = 0; ix < 2; ix++) {
          for (let iy = 0; iy < 2; iy++) {
            for (let iz = 0; iz < 2; iz++) {
              const dx = cornersX[ix] - cx;
              const dy = cornersY[iy] - cy;
              const dz = cornersZ[iz] - cz;
              const u = dx * Rx + dz * Rz;
              const v = dx * Ux + dy * Uy + dz * Uz;
              if (u < minU) minU = u;
              if (u > maxU) maxU = u;
              if (v < minV) minV = v;
              if (v > maxV) maxV = v;
            }
          }
        }

        const padX = 150;
        const padY = 148;
        const availW = Math.max(120, width - padX);
        const availH = Math.max(120, height - padY);
        const spanU = Math.max(1.5, maxU - minU);
        const spanV = Math.max(1.5, maxV - minV);
        const baseScale = Math.min(availW / spanU, availH / spanV);
        const scale = baseScale * zoom;

        const midU = (minU + maxU) / 2;
        const midV = (minV + maxV) / 2;
        const screenCx = width / 2 - midU * scale;
        const screenCy = height / 2 + 6 + midV * scale;

        function project(x, y, z) {
          const dx = x - cx;
          const dy = y - cy;
          const dz = z - cz;
          const u = dx * Rx + dz * Rz;
          const v = dx * Ux + dy * Uy + dz * Uz;
          return [screenCx + u * scale, screenCy - v * scale];
        }

        // Exact inverse projection onto horizontal floor plane y = planeY
        function unprojectFloor(sx, sy, planeY) {
          if (Math.abs(sinPitch) < 0.04) return null;
          const u = (sx - screenCx) / scale;
          const dy = planeY - cy;
          const w = (screenCy - sy) / scale - dy * cosPitch;
          const v = -w / sinPitch;
          const dx = u * cosYaw + v * sinYaw;
          const dz = -u * sinYaw + v * cosYaw;
          return { x: dx + cx, z: dz + cz };
        }

        return {
          a, b, h, gapY, effH,
          vx, vy, vz,
          scale,
          project,
          unprojectFloor
        };
      }

      function drawQuad(pts, fillStyle, strokeStyle, lineWidth) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        ctx.lineTo(pts[1][0], pts[1][1]);
        ctx.lineTo(pts[2][0], pts[2][1]);
        ctx.lineTo(pts[3][0], pts[3][1]);
        ctx.closePath();
        if (fillStyle) {
          ctx.fillStyle = fillStyle;
          ctx.fill();
        }
        if (strokeStyle) {
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth || 1;
          ctx.stroke();
        }
      }

      function drawLine3D(proj, p1, p2, color, width, dash) {
        const s1 = proj.project(p1[0], p1[1], p1[2]);
        const s2 = proj.project(p2[0], p2[1], p2[2]);
        ctx.beginPath();
        if (dash) ctx.setLineDash(dash);
        else ctx.setLineDash([]);
        ctx.moveTo(s1[0], s1[1]);
        ctx.lineTo(s2[0], s2[1]);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      function drawBackPrismFaces(proj) {
        const { a, b, h, gapY, effH, vx, vy, vz, project } = proj;
        const gridStroke = 'rgba(148, 163, 184, 0.34)';
        const wallFill = 'rgba(226, 232, 240, 0.32)';
        const floorFill = 'rgba(219, 234, 254, 0.35)';

        // Floor (y = 0) if viewing from above (vy >= 0)
        if (vy >= 0) {
          const pts = [
            project(0, 0, 0),
            project(a, 0, 0),
            project(a, 0, b),
            project(0, 0, b)
          ];
          drawQuad(pts, floorFill, 'rgba(100, 116, 139, 0.45)', 1.2);
          for (let x = 1; x < a; x++) {
            drawLine3D(proj, [x, 0, 0], [x, 0, b], gridStroke, 0.9);
          }
          for (let z = 1; z < b; z++) {
            drawLine3D(proj, [0, 0, z], [a, 0, z], gridStroke, 0.9);
          }
        } else {
          const pts = [
            project(0, effH, 0),
            project(a, effH, 0),
            project(a, effH, b),
            project(0, effH, b)
          ];
          drawQuad(pts, wallFill, 'rgba(100, 116, 139, 0.4)', 1.1);
        }

        // Back X wall (x = 0 if vx >= 0 else x = a)
        const bx = vx >= 0 ? 0 : a;
        {
          const pts = [
            project(bx, 0, 0),
            project(bx, effH, 0),
            project(bx, effH, b),
            project(bx, 0, b)
          ];
          drawQuad(pts, wallFill, 'rgba(100, 116, 139, 0.38)', 1.1);
          if (gapY === 0) {
            for (let z = 1; z < b; z++) {
              drawLine3D(proj, [bx, 0, z], [bx, effH, z], gridStroke, 0.8);
            }
            for (let y = 1; y < h; y++) {
              drawLine3D(proj, [bx, y, 0], [bx, y, b], gridStroke, 0.8);
            }
          }
        }

        // Back Z wall (z = 0 if vz >= 0 else z = b)
        const bz = vz >= 0 ? 0 : b;
        {
          const pts = [
            project(0, 0, bz),
            project(a, 0, bz),
            project(a, effH, bz),
            project(0, effH, bz)
          ];
          drawQuad(pts, wallFill, 'rgba(100, 116, 139, 0.38)', 1.1);
          if (gapY === 0) {
            for (let x = 1; x < a; x++) {
              drawLine3D(proj, [x, 0, bz], [x, effH, bz], gridStroke, 0.8);
            }
            for (let y = 1; y < h; y++) {
              drawLine3D(proj, [0, y, bz], [a, y, bz], gridStroke, 0.8);
            }
          }
        }
      }

      function drawFrontPrismWireframeAndLabels(proj) {
        const { a, b, h, effH, vx, vy, vz, project } = proj;
        const fx = vx >= 0 ? a : 0;
        const fz = vz >= 0 ? b : 0;
        const fy = vy >= 0 ? effH : 0;

        const wireColor = 'rgba(71, 85, 105, 0.58)';
        // 3 front edges meeting at front-top corner (fx, fy, fz) + vertical/base edges
        drawLine3D(proj, [0, fy, fz], [a, fy, fz], wireColor, 1.35);
        drawLine3D(proj, [fx, fy, 0], [fx, fy, b], wireColor, 1.35);
        drawLine3D(proj, [fx, 0, fz], [fx, effH, fz], wireColor, 1.35);

        // Remaining outer frame edges so all 12 prism edges are crisp
        drawLine3D(proj, [0, 0, fz], [a, 0, fz], 'rgba(37, 99, 235, 0.75)', 2.0);
        drawLine3D(proj, [fx, 0, 0], [fx, 0, b], 'rgba(5, 150, 105, 0.75)', 2.0);
        drawLine3D(proj, [0, 0, fz], [0, effH, fz], wireColor, 1.2);
        drawLine3D(proj, [fx, 0, 0], [fx, effH, 0], wireColor, 1.2);
        drawLine3D(proj, [0, fy, 0], [a, fy, 0], wireColor, 1.1);
        drawLine3D(proj, [0, fy, 0], [0, fy, b], wireColor, 1.1);

        // Highlight vertical height edge on outer right/left silhouette
        const hxEdge = vx >= 0 ? a : 0;
        const hzEdge = vz >= 0 ? 0 : b;
        drawLine3D(proj, [hxEdge, 0, hzEdge], [hxEdge, effH, hzEdge], 'rgba(217, 119, 6, 0.85)', 2.2);

        // Dimension Callout Pills pushed outward from prism center
        const prismCenter = project(a / 2, effH / 2, b / 2);

        function outwardOffset(anchor, dist) {
          const dx = anchor[0] - prismCenter[0];
          const dy = anchor[1] - prismCenter[1];
          const len = Math.hypot(dx, dy) || 1;
          return [(dx / len) * dist, (dy / len) * dist];
        }

        const aMid = project(a / 2, 0, fz);
        const aOff = outwardOffset(aMid, 22);
        drawBadgeLabel(
          aMid,
          aOff[0], Math.max(14, aOff[1]),
          'a = ' + a + ' br',
          '#2563eb', '#eff6ff', '#93c5fd'
        );

        const bMid = project(fx, 0, b / 2);
        const bOff = outwardOffset(bMid, 22);
        drawBadgeLabel(
          bMid,
          bOff[0], Math.max(14, bOff[1]),
          'b = ' + b + ' br',
          '#059669', '#ecfdf5', '#6ee7b7'
        );

        const hMid = project(hxEdge, effH / 2, hzEdge);
        const outDirX = hMid[0] >= prismCenter[0] ? 36 : -36;
        drawBadgeLabel(
          hMid,
          outDirX, 0,
          'h = ' + h + ' br',
          '#d97706', '#fffbeb', '#fcd34d'
        );
      }

      function drawBadgeLabel(pt, offsetX, offsetY, text, textColor, bgColor, borderColor) {
        const x = pt[0] + offsetX;
        const y = pt[1] + offsetY;
        ctx.font = '700 12px system-ui, -apple-system, sans-serif';
        const w = ctx.measureText(text).width + 14;
        const h = 22;
        const rx = x - w / 2;
        const ry = y - h / 2;

        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(rx, ry, w, h, 6);
        } else {
          ctx.rect(rx, ry, w, h);
        }
        ctx.fillStyle = bgColor;
        ctx.fill();
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = textColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, x, y + 0.5);
      }

      function drawScene() {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(200, Math.floor(rect.width));
        const hPx = Math.max(200, Math.floor(rect.height));

        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(hPx * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(hPx * dpr);
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, hPx);

        const proj = computeProjection(w, hPx);
        currentProj = proj;
        hitFaces = [];

        drawBackPrismFaces(proj);

        const { a, b, h, gapY, vx, vy, vz, project, scale } = proj;
        const grid = state.grid;
        const maxVisibleY = Math.min(h, state.sliceMaxY);
        const edgeLineW = scale > 26 ? 0.95 : 0.65;

        // Exact back-to-front traversal indices along X, Z, Y
        const xStart = vx >= 0 ? 0 : a - 1;
        const xEnd = vx >= 0 ? a : -1;
        const xStep = vx >= 0 ? 1 : -1;

        const zStart = vz >= 0 ? 0 : b - 1;
        const zEnd = vz >= 0 ? b : -1;
        const zStep = vz >= 0 ? 1 : -1;

        const yStart = vy >= 0 ? 0 : maxVisibleY - 1;
        const yEnd = vy >= 0 ? maxVisibleY : -1;
        const yStep = vy >= 0 ? 1 : -1;

        const hover = state.hoverTarget;

        function isSolid(cx, cy, cz) {
          if (cx < 0 || cx >= a || cz < 0 || cz >= b || cy < 0 || cy >= maxVisibleY) return false;
          return grid[idx(cx, cy, cz, a, b)] === 1;
        }

        ctx.lineJoin = 'round';

        for (let y = yStart; y !== yEnd; y += yStep) {
          const y0 = y * (1 + gapY);
          const y1 = y0 + 1;

          for (let z = zStart; z !== zEnd; z += zStep) {
            for (let x = xStart; x !== xEnd; x += xStep) {
              const occupied = grid[idx(x, y, z, a, b)] === 1;
              const isHoverAdd = hover && hover.mode === 'add' && hover.x === x && hover.y === y && hover.z === z;
              const isHoverErase = hover && hover.mode === 'erase' && hover.x === x && hover.y === y && hover.z === z;

              if (!occupied && !isHoverAdd) continue;

              if (occupied) {
                const baseHex = isHoverErase ? '#ef4444' : getCubeBaseHex(x, y, z);
                const cols = getShadedColors(baseHex);

                // X face (+X if vx >= 0 else -X)
                if (vx >= 0) {
                  if (!isSolid(x + 1, y, z)) {
                    const pts = [
                      project(x + 1, y0, z),
                      project(x + 1, y1, z),
                      project(x + 1, y1, z + 1),
                      project(x + 1, y0, z + 1)
                    ];
                    drawQuad(pts, cols.xFace, cols.stroke, edgeLineW);
                    hitFaces.push({ pts, x, y, z, nx: 1, ny: 0, nz: 0 });
                  }
                } else {
                  if (!isSolid(x - 1, y, z)) {
                    const pts = [
                      project(x, y0, z),
                      project(x, y1, z),
                      project(x, y1, z + 1),
                      project(x, y0, z + 1)
                    ];
                    drawQuad(pts, cols.xFace, cols.stroke, edgeLineW);
                    hitFaces.push({ pts, x, y, z, nx: -1, ny: 0, nz: 0 });
                  }
                }

                // Z face (+Z if vz >= 0 else -Z)
                if (vz >= 0) {
                  if (!isSolid(x, y, z + 1)) {
                    const pts = [
                      project(x, y0, z + 1),
                      project(x + 1, y0, z + 1),
                      project(x + 1, y1, z + 1),
                      project(x, y1, z + 1)
                    ];
                    drawQuad(pts, cols.zFace, cols.stroke, edgeLineW);
                    hitFaces.push({ pts, x, y, z, nx: 0, ny: 0, nz: 1 });
                  }
                } else {
                  if (!isSolid(x, y, z - 1)) {
                    const pts = [
                      project(x, y0, z),
                      project(x + 1, y0, z),
                      project(x + 1, y1, z),
                      project(x, y1, z)
                    ];
                    drawQuad(pts, cols.zFace, cols.stroke, edgeLineW);
                    hitFaces.push({ pts, x, y, z, nx: 0, ny: 0, nz: -1 });
                  }
                }

                // Y face (+Y if vy >= 0 else -Y)
                if (vy >= 0) {
                  if (gapY > 0.001 || !isSolid(x, y + 1, z)) {
                    const pts = [
                      project(x, y1, z),
                      project(x + 1, y1, z),
                      project(x + 1, y1, z + 1),
                      project(x, y1, z + 1)
                    ];
                    drawQuad(pts, cols.top, cols.stroke, edgeLineW);
                    hitFaces.push({ pts, x, y, z, nx: 0, ny: 1, nz: 0 });
                  }
                } else {
                  if (gapY > 0.001 || !isSolid(x, y - 1, z)) {
                    const pts = [
                      project(x, y0, z),
                      project(x + 1, y0, z),
                      project(x + 1, y0, z + 1),
                      project(x, y0, z + 1)
                    ];
                    drawQuad(pts, cols.bottom, cols.stroke, edgeLineW);
                    hitFaces.push({ pts, x, y, z, nx: 0, ny: -1, nz: 0 });
                  }
                }
              } else if (isHoverAdd) {
                // Translucent ghost preview cube at exact depth order
                const ghostFill = 'rgba(16, 185, 129, 0.34)';
                const ghostStroke = 'rgba(5, 150, 105, 0.88)';
                const gx = vx >= 0 ? x + 1 : x;
                const gz = vz >= 0 ? z + 1 : z;
                const gy = vy >= 0 ? y1 : y0;

                drawQuad([
                  project(gx, y0, z),
                  project(gx, y1, z),
                  project(gx, y1, z + 1),
                  project(gx, y0, z + 1)
                ], ghostFill, ghostStroke, 1.3);

                drawQuad([
                  project(x, y0, gz),
                  project(x + 1, y0, gz),
                  project(x + 1, y1, gz),
                  project(x, y1, gz)
                ], ghostFill, ghostStroke, 1.3);

                drawQuad([
                  project(x, gy, z),
                  project(x + 1, gy, z),
                  project(x + 1, gy, z + 1),
                  project(x, gy, z + 1)
                ], 'rgba(52, 211, 153, 0.45)', ghostStroke, 1.3);
              }
            }
          }
        }

        drawFrontPrismWireframeAndLabels(proj);
      }

      // Point-in-convex-quad hit test
      function pointInQuad(px, py, pts) {
        let pos = 0;
        let neg = 0;
        for (let i = 0; i < 4; i++) {
          const x1 = pts[i][0], y1 = pts[i][1];
          const x2 = pts[(i + 1) % 4][0], y2 = pts[(i + 1) % 4][1];
          const cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
          if (cross > 0) pos++;
          else if (cross < 0) neg++;
          if (pos > 0 && neg > 0) return false;
        }
        return true;
      }

      function computeHoverTarget(sx, sy) {
        if (state.pointerMode === 'orbit' || !currentProj) return null;
        const { a, b, h } = state;

        // Check visible cube faces from front-most to back-most
        for (let i = hitFaces.length - 1; i >= 0; i--) {
          const f = hitFaces[i];
          if (pointInQuad(sx, sy, f.pts)) {
            if (state.pointerMode === 'erase') {
              return { mode: 'erase', x: f.x, y: f.y, z: f.z };
            }
            if (state.pointerMode === 'add') {
              const nx = f.x + f.nx;
              const ny = f.y + f.ny;
              const nz = f.z + f.nz;
              if (nx >= 0 && nx < a && ny >= 0 && ny < h && nz >= 0 && nz < b) {
                if (state.grid[idx(nx, ny, nz, a, b)] === 0) {
                  return { mode: 'add', x: nx, y: ny, z: nz };
                }
              }
              return null;
            }
          }
        }

        // If in 'add' mode and no existing cube face hit, check floor grid y = 0
        if (state.pointerMode === 'add') {
          const floorHit = currentProj.unprojectFloor(sx, sy, 0);
          if (floorHit) {
            const fx = Math.floor(floorHit.x);
            const fz = Math.floor(floorHit.z);
            if (fx >= 0 && fx < a && fz >= 0 && fz < b) {
              for (let y = 0; y < h; y++) {
                if (state.grid[idx(fx, y, fz, a, b)] === 0) {
                  return { mode: 'add', x: fx, y, z: fz };
                }
              }
            }
          }
        }
        return null;
      }

      // =========================================================================
      // UI Synchronization & Readouts
      // =========================================================================
      function fmtInt(n) {
        return n.toLocaleString('tr-TR');
      }

      function syncControlsFromState() {
        document.getElementById('inputA').value = String(state.a);
        document.getElementById('sliderA').value = String(state.a);
        document.getElementById('inputB').value = String(state.b);
        document.getElementById('sliderB').value = String(state.b);
        document.getElementById('inputH').value = String(state.h);
        document.getElementById('sliderH').value = String(state.h);

        document.getElementById('lblRowCount').textContent = fmtInt(state.a);
        document.getElementById('lblLayerCount').textContent = fmtInt(state.a * state.b);

        const sliderSlice = document.getElementById('sliderSlice');
        sliderSlice.max = String(state.h);
        if (state.sliceMaxY > state.h) state.sliceMaxY = state.h;
        sliderSlice.value = String(state.sliceMaxY);
        document.getElementById('lblSliceVal').textContent =
          state.sliceMaxY === state.h
            ? 'Tümü (' + state.h + ' / ' + state.h + ')'
            : state.sliceMaxY + ' / ' + state.h + ' katman';

        const gapPct = Math.round(state.gapRatio * 100);
        document.getElementById('sliderGap').value = String(gapPct);
        document.getElementById('lblGapVal').textContent = '%' + gapPct;

        document.querySelectorAll('[data-colormode]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.colormode === state.colorMode);
        });

        document.querySelectorAll('[data-pointermode]').forEach((btn) => {
          const m = btn.dataset.pointermode;
          btn.classList.remove('active', 'active-add', 'active-erase');
          if (m === state.pointerMode) {
            if (m === 'add') btn.classList.add('active-add');
            else if (m === 'erase') btn.classList.add('active-erase');
            else btn.classList.add('active');
          }
        });

        const btnHide = document.getElementById('btnHideFormula');
        btnHide.classList.toggle('active-toggle', state.hideFormula);
        btnHide.textContent = state.hideFormula
          ? '🔓 Hacmi Göster (Gizli)'
          : '👁️ Hacmi Gizle (Tahmin Modu)';

        const btnSound = document.getElementById('btnSoundToggle');
        btnSound.textContent = state.soundOn ? '🔊 Ses: Açık' : '🔇 Ses: Kapalı';
      }

      function updateReadouts() {
        const { a, b, h, placedCount, hideFormula, appTab } = state;
        const baseArea = a * b;
        const totalVol = baseArea * h;
        const remaining = Math.max(0, totalVol - placedCount);
        const pct = totalVol > 0 ? (placedCount / totalVol) * 100 : 0;

        const fullLayers = Math.floor(placedCount / baseArea);
        const extraCubes = placedCount % baseArea;

        // Placed count is ALWAYS truthful so students can count what's inside!
        document.getElementById('kpiPlacedCount').textContent = fmtInt(placedCount);
        document.getElementById('kpiPlacedDetail').textContent =
          fullLayers + ' tam katman' + (extraCubes > 0 ? ' + ' + fmtInt(extraCubes) + ' küp' : '');

        const maskTotals = hideFormula || (appTab === 'quiz' && !state.quizAnsweredCurrent);

        const kpiBaseArea = document.getElementById('kpiBaseArea');
        const kpiBaseFormula = document.getElementById('kpiBaseFormula');
        const kpiTotalVol = document.getElementById('kpiTotalVolume');
        const kpiVolFormula = document.getElementById('kpiVolFormula');
        const kpiRem = document.getElementById('kpiRemaining');
        const kpiPct = document.getElementById('kpiPercentText');
        const kpiBar = document.getElementById('kpiProgressBar');
        const footerExp = document.getElementById('footerExplanation');

        if (maskTotals) {
          kpiBaseArea.innerHTML = '? <span style="font-size:13px; color:var(--text-soft);">küp</span>';
          kpiBaseFormula.textContent = 'a = ' + a + ' br, b = ' + b + ' br';

          if (appTab === 'explore') {
            kpiTotalVol.innerHTML = '';
            const revealBtn = document.createElement('button');
            revealBtn.type = 'button';
            revealBtn.className = 'reveal-inline-btn';
            revealBtn.textContent = '🔓 Cevabı Göster';
            revealBtn.addEventListener('click', function () {
              state.hideFormula = false;
              syncControlsFromState();
              renderAll();
            });
            kpiTotalVol.appendChild(revealBtn);
          } else {
            kpiTotalVol.textContent = '? br³';
          }
          kpiVolFormula.textContent = 'Tahmin Modu aktif — prizma kaç küp alır?';
          kpiRem.textContent = '? küp boş';
          kpiPct.textContent = 'İçinde ' + fmtInt(placedCount) + ' birim küp var';
          kpiBar.style.width = '0%';

          footerExp.innerHTML =
            '<span class="formula-pill" style="color:var(--col-a);">Boy: ' + a + ' br</span>' +
            '<span class="formula-pill" style="color:var(--col-b);">En: ' + b + ' br</span>' +
            '<span class="formula-pill" style="color:var(--col-h);">Yükseklik: ' + h + ' br</span>' +
            '<span>İçindeki küp sayısı: <strong>' + fmtInt(placedCount) + '</strong>. Tam dolduğunda kaç birim küp olacağını tahmin edin!</span>';
        } else {
          kpiBaseArea.innerHTML = fmtInt(baseArea) + ' <span style="font-size:14px; font-weight:600; color:var(--text-soft);">küp</span>';
          kpiBaseFormula.textContent = 'Taban: ' + a + ' × ' + b + ' = ' + fmtInt(baseArea) + ' birim küp';

          kpiTotalVol.innerHTML = fmtInt(totalVol) + ' <span style="font-size:15px; font-weight:700;">br³</span>';
          kpiVolFormula.textContent = 'V = ' + a + ' × ' + b + ' × ' + h + ' = ' + fmtInt(totalVol) + ' br³';

          kpiRem.innerHTML = fmtInt(remaining) + ' <span style="font-size:13.5px; font-weight:600; color:var(--text-soft);">küp boş</span>';
          kpiPct.textContent = '%' + pct.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' dolu';
          kpiBar.style.width = Math.min(100, pct) + '%';

          footerExp.innerHTML =
            '<span class="formula-pill" style="color:var(--col-b);">1 Katman = ' + a + ' × ' + b + ' = ' + fmtInt(baseArea) + ' küp</span>' +
            '<span>×</span>' +
            '<span class="formula-pill" style="color:var(--col-h);">' + h + ' Katman</span>' +
            '<span>=</span>' +
            '<span class="formula-pill" style="color:var(--col-v);">Hacim: ' + fmtInt(totalVol) + ' birim küp (br³)</span>';
        }
      }

      function renderAll() {
        updateReadouts();
        drawScene();
      }

      // =========================================================================
      // Classroom Quiz Generator (Sınıf Etkinliği)
      // =========================================================================
      function randInt(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
      }

      function generateQuizQuestion() {
        stopFillAnimation();
        state.quizAnsweredCurrent = false;

        let minD = 2, maxD = 5;
        let diffLabel = 'Temel Düzey';
        if (state.quizDiff === 'medium') {
          minD = 4; maxD = 9; diffLabel = 'Orta Düzey';
        } else if (state.quizDiff === 'hard') {
          minD = 8; maxD = 14; diffLabel = 'İleri Düzey (12×12×12+)';
        }
        document.getElementById('quizLevelBadge').textContent = diffLabel;

        // Ensure 12x12x12 appears nicely in hard mode sometimes
        let a = randInt(minD, maxD);
        let b = randInt(minD, maxD);
        let h = randInt(minD, maxD);
        if (state.quizDiff === 'hard' && Math.random() < 0.28) {
          a = 12; b = 12; h = 12;
        }

        initGrid(a, b, h, false);

        const types = ['edge_guide', 'missing_cubes', 'layer_stack'];
        const qType = types[randInt(0, types.length - 1)];
        const totalVol = a * b * h;
        const baseArea = a * b;

        let typeTitle = '';
        let promptText = '';
        let answer = totalVol;
        let hint = '';

        if (qType === 'edge_guide') {
          for (let x = 0; x < a; x++) state.grid[idx(x, 0, 0, a, b)] = 1;
          for (let z = 0; z < b; z++) state.grid[idx(0, 0, z, a, b)] = 1;
          for (let y = 0; y < h; y++) state.grid[idx(0, y, 0, a, b)] = 1;
          recountPlaced();
          state.colorMode = 'axes';

          typeTitle = 'KENAR KILAVUZUNDAN TOPLAM HACİM';
          promptText = 'Prizmanın içine boy, en ve yüksekliği gösterecek şekilde ' +
            fmtInt(state.placedCount) + ' adet birim küp dizilmiştir. Prizma tamamen doldurulduğunda toplam hacmi kaç birim küp (br³) olur?';
          answer = totalVol;
          hint = 'Tabanda 1 sırada ' + a + ' küp ve ' + b + ' sıra var (1 katman = ' + a + ' × ' + b + ' = ' + fmtInt(baseArea) + ' küp). Toplam ' + h + ' katman üst üste gelecek!';
        } else if (qType === 'missing_cubes') {
          const filledLayers = randInt(1, Math.max(1, h - 1));
          addNCubesOrdered(filledLayers * baseArea);
          state.colorMode = 'layer';

          typeTitle = 'EKSİK BİRİM KÜP SAYISINI BULMA';
          promptText = 'Prizmanın içinde şu an ' + filledLayers + ' tam katman (' + fmtInt(state.placedCount) +
            ' birim küp) bulunuyor. Prizmanın tamamen dolması için kaç birim küp DAHA eklenmelidir?';
          answer = totalVol - state.placedCount;
          hint = 'Toplam yükseklik ' + h + ' birim, ' + filledLayers + ' katmanı dolu. Geriye ' + (h - filledLayers) +
            ' boş katman kaldı ve her katman ' + a + ' × ' + b + ' = ' + fmtInt(baseArea) + ' birim küp alır.';
        } else {
          addNCubesOrdered(baseArea);
          state.colorMode = 'layer';

          typeTitle = 'TABAN KATMANINDAN HACİM HESAPLAMA';
          promptText = 'Prizmanın taban katmanı tamamen doldurulduğunda ' + fmtInt(baseArea) +
            ' birim küp almaktadır. Yüksekliği ' + h + ' birim olan bu prizmanın tamamı kaç birim küp alır?';
          answer = totalVol;
          hint = 'Taban katmanında ' + fmtInt(baseArea) + ' küp var. Bu katmandan üst üste ' + h + ' tane dizildiğini düşünün.';
        }

        state.quizQuestion = { type: qType, answer, hint, a, b, h };

        document.getElementById('quizTypeLabel').textContent = typeTitle;
        document.getElementById('quizQuestionText').textContent = promptText;
        const inputEl = document.getElementById('quizAnswerInput');
        inputEl.value = '';
        const fb = document.getElementById('quizFeedback');
        fb.classList.add('hidden');

        syncControlsFromState();
        renderAll();
      }

      function checkQuizAnswer() {
        if (!state.quizQuestion) return;
        const raw = document.getElementById('quizAnswerInput').value.trim();
        const fb = document.getElementById('quizFeedback');
        fb.classList.remove('hidden', 'feedback-ok', 'feedback-warn');

        if (raw === '') {
          fb.classList.add('feedback-warn');
          fb.textContent = 'Lütfen önce sayısal bir tahmin yazın.';
          return;
        }

        const val = parseInt(raw, 10);
        const expected = state.quizQuestion.answer;

        if (!state.quizAnsweredCurrent) {
          state.quizTotal++;
        }

        if (val === expected) {
          if (!state.quizAnsweredCurrent) {
            state.quizCorrect++;
            state.quizStreak++;
            state.quizAnsweredCurrent = true;
          }
          playTick(620, 0.12);
          fb.classList.add('feedback-ok');
          fb.textContent = '🎉 Harika! Doğru cevap: ' + fmtInt(expected) + ' birim küp. Şimdi "▶ Doldurarak Kanıtla" ile küplerin dizilişini izleyebilirsiniz.';
        } else {
          state.quizStreak = 0;
          playTick(190, 0.1);
          fb.classList.add('feedback-warn');
          fb.textContent = 'Henüz değil (' + fmtInt(val) + ' yazdınız). Küpleri ve katmanları tekrar sayıp yeniden deneyin veya İpucu alın!';
        }

        document.getElementById('lblQuizCorrect').textContent = String(state.quizCorrect);
        document.getElementById('lblQuizTotal').textContent = String(state.quizTotal);
        document.getElementById('lblQuizStreak').textContent = state.quizStreak + ' 🔥';
        renderAll();
      }

      // =========================================================================
      // Event Listeners Setup
      // =========================================================================
      function bindEvents() {
        // Tabs
        document.getElementById('tabExplore').addEventListener('click', function () {
          state.appTab = 'explore';
          document.getElementById('tabExplore').classList.add('active');
          document.getElementById('tabExplore').setAttribute('aria-selected', 'true');
          document.getElementById('tabQuiz').classList.remove('active');
          document.getElementById('tabQuiz').setAttribute('aria-selected', 'false');
          document.getElementById('panelExplore').classList.remove('hidden');
          document.getElementById('panelQuiz').classList.add('hidden');
          renderAll();
        });

        document.getElementById('tabQuiz').addEventListener('click', function () {
          state.appTab = 'quiz';
          document.getElementById('tabQuiz').classList.add('active');
          document.getElementById('tabQuiz').setAttribute('aria-selected', 'true');
          document.getElementById('tabExplore').classList.remove('active');
          document.getElementById('tabExplore').setAttribute('aria-selected', 'false');
          document.getElementById('panelQuiz').classList.remove('hidden');
          document.getElementById('panelExplore').classList.add('hidden');
          if (!state.quizQuestion) generateQuizQuestion();
          else renderAll();
        });

        // Header Toggles
        document.getElementById('btnHideFormula').addEventListener('click', function () {
          state.hideFormula = !state.hideFormula;
          syncControlsFromState();
          renderAll();
        });

        document.getElementById('btnSoundToggle').addEventListener('click', function () {
          state.soundOn = !state.soundOn;
          if (state.soundOn) playTick(480, 0.05);
          syncControlsFromState();
        });

        // Dimension Sliders & Inputs
        ['A', 'B', 'H'].forEach((axis) => {
          const key = axis.toLowerCase();
          const slider = document.getElementById('slider' + axis);
          const input = document.getElementById('input' + axis);

          slider.addEventListener('input', function () {
            const next = { a: state.a, b: state.b, h: state.h };
            next[key] = parseInt(slider.value, 10);
            setDimensions(next.a, next.b, next.h, true);
          });

          input.addEventListener('change', function () {
            const next = { a: state.a, b: state.b, h: state.h };
            next[key] = parseInt(input.value, 10) || 1;
            setDimensions(next.a, next.b, next.h, true);
          });
        });

        // Dimension +/- Steppers
        document.querySelectorAll('.step-btn').forEach((btn) => {
          btn.addEventListener('click', function () {
            const dim = btn.dataset.dim;
            const delta = parseInt(btn.dataset.delta, 10);
            const next = { a: state.a, b: state.b, h: state.h };
            next[dim] = Math.max(1, Math.min(15, next[dim] + delta));
            setDimensions(next.a, next.b, next.h, true);
          });
        });

        // Preset Chips
        document.querySelectorAll('.preset-chip').forEach((chip) => {
          chip.addEventListener('click', function () {
            const parts = chip.dataset.preset.split(',').map(Number);
            // Set empty or 1-layer preview so teacher can demonstrate filling immediately
            initGrid(parts[0], parts[1], parts[2], false);
            syncControlsFromState();
            renderAll();
          });
        });

        // Fill & Count Buttons
        document.getElementById('btnPlayFill').addEventListener('click', function () {
          if (state.isPlaying) stopFillAnimation();
          else startFillAnimation();
        });

        document.getElementById('btnAddOne').addEventListener('click', function () {
          stopFillAnimation();
          addNCubesOrdered(1);
          syncControlsFromState();
          renderAll();
        });

        document.getElementById('btnRemOne').addEventListener('click', function () {
          stopFillAnimation();
          removeNCubesOrdered(1);
          syncControlsFromState();
          renderAll();
        });

        document.getElementById('btnAddRow').addEventListener('click', addNextRow);
        document.getElementById('btnAddLayer').addEventListener('click', addNextLayer);
        document.getElementById('btnRemLayer').addEventListener('click', removeTopLayer);
        document.getElementById('btnEdgeGuide').addEventListener('click', setEdgeGuideCubes);
        document.getElementById('btnFillAll').addEventListener('click', fillAllInstant);
        document.getElementById('btnClearAll').addEventListener('click', clearAllInstant);

        // Color Modes
        document.querySelectorAll('[data-colormode]').forEach((btn) => {
          btn.addEventListener('click', function () {
            state.colorMode = btn.dataset.colormode;
            syncControlsFromState();
            renderAll();
          });
        });

        // Gap & Slice Sliders
        document.getElementById('sliderGap').addEventListener('input', function (e) {
          state.gapRatio = parseInt(e.target.value, 10) / 100;
          document.getElementById('lblGapVal').textContent = '%' + e.target.value;
          drawScene();
        });

        document.getElementById('sliderSlice').addEventListener('input', function (e) {
          state.sliceMaxY = parseInt(e.target.value, 10);
          syncControlsFromState();
          drawScene();
        });

        // Pointer Mode Toolbar
        document.querySelectorAll('[data-pointermode]').forEach((btn) => {
          btn.addEventListener('click', function () {
            state.pointerMode = btn.dataset.pointermode;
            state.hoverTarget = null;
            syncControlsFromState();
            drawScene();
          });
        });

        // Camera Presets & Zoom
        document.querySelectorAll('[data-cam]').forEach((btn) => {
          btn.addEventListener('click', function () {
            const c = btn.dataset.cam;
            if (c === 'iso') { state.yaw = 0.68; state.pitch = 0.50; }
            else if (c === 'top') { state.yaw = 0.0; state.pitch = 1.48; }
            else if (c === 'front') { state.yaw = 0.08; state.pitch = 0.16; }
            else if (c === 'side') { state.yaw = 1.49; state.pitch = 0.16; }
            drawScene();
          });
        });

        document.getElementById('btnZoomIn').addEventListener('click', function () {
          state.zoom = Math.min(2.4, state.zoom * 1.18);
          drawScene();
        });

        document.getElementById('btnZoomOut').addEventListener('click', function () {
          state.zoom = Math.max(0.55, state.zoom / 1.18);
          drawScene();
        });

        document.getElementById('btnResetCam').addEventListener('click', function () {
          state.yaw = 0.68;
          state.pitch = 0.50;
          state.zoom = 1.0;
          state.gapRatio = 0;
          state.sliceMaxY = state.h;
          syncControlsFromState();
          drawScene();
        });

        // Quiz Controls
        document.querySelectorAll('[data-quizdiff]').forEach((btn) => {
          btn.addEventListener('click', function () {
            document.querySelectorAll('[data-quizdiff]').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            state.quizDiff = btn.dataset.quizdiff;
            generateQuizQuestion();
          });
        });

        document.getElementById('btnCheckAnswer').addEventListener('click', checkQuizAnswer);
        document.getElementById('quizAnswerInput').addEventListener('keydown', function (e) {
          if (e.key === 'Enter') checkQuizAnswer();
        });

        document.getElementById('btnQuizHint').addEventListener('click', function () {
          if (!state.quizQuestion) return;
          const fb = document.getElementById('quizFeedback');
          fb.classList.remove('hidden', 'feedback-ok');
          fb.classList.add('feedback-warn');
          fb.textContent = '💡 İpucu: ' + state.quizQuestion.hint;
        });

        document.getElementById('btnQuizProve').addEventListener('click', function () {
          state.quizAnsweredCurrent = true;
          const fb = document.getElementById('quizFeedback');
          if (state.quizQuestion) {
            fb.classList.remove('hidden', 'feedback-warn');
            fb.classList.add('feedback-ok');
            fb.textContent = 'Doğru Cevap: ' + fmtInt(state.quizQuestion.answer) +
              ' birim küp. Prizma birim küplerle doldurularak sayılıyor...';
          }
          startFillAnimation();
        });

        document.getElementById('btnNextQuestion').addEventListener('click', generateQuizQuestion);

        // Canvas Pointer Interactions (Orbit + Click-to-Add / Click-to-Erase)
        canvas.addEventListener('pointerdown', function (e) {
          canvas.setPointerCapture(e.pointerId);
          state.isDragging = true;
          state.dragMoved = false;
          state.downX = e.clientX;
          state.downY = e.clientY;
          state.lastX = e.clientX;
          state.lastY = e.clientY;
        });

        canvas.addEventListener('pointermove', function (e) {
          const rect = canvas.getBoundingClientRect();
          const sx = e.clientX - rect.left;
          const sy = e.clientY - rect.top;

          if (state.isDragging) {
            const dx = e.clientX - state.lastX;
            const dy = e.clientY - state.lastY;
            if (Math.hypot(e.clientX - state.downX, e.clientY - state.downY) > 5) {
              state.dragMoved = true;
            }
            if (state.dragMoved || state.pointerMode === 'orbit') {
              state.yaw -= dx * 0.0085;
              state.pitch = Math.max(-0.35, Math.min(1.50, state.pitch + dy * 0.0085));
              state.lastX = e.clientX;
              state.lastY = e.clientY;
              state.hoverTarget = null;
              drawScene();
              return;
            }
          }

          const nextHover = computeHoverTarget(sx, sy);
          const prev = state.hoverTarget;
          const changed =
            (!!nextHover !== !!prev) ||
            (nextHover && prev && (nextHover.x !== prev.x || nextHover.y !== prev.y || nextHover.z !== prev.z || nextHover.mode !== prev.mode));

          if (changed) {
            state.hoverTarget = nextHover;
            const statusEl = document.getElementById('hoverStatusText');
            if (nextHover) {
              statusEl.textContent =
                (nextHover.mode === 'add' ? '➕ Küp Ekle: ' : '➖ Küp Sil: ') +
                'Sıra ' + (nextHover.x + 1) + ', Derinlik ' + (nextHover.z + 1) + ', Katman ' + (nextHover.y + 1);
            } else {
              statusEl.textContent = 'Sürükleyerek 360° döndürün • Tekerlekle yakınlaştırın';
            }
            drawScene();
          }
        });

        canvas.addEventListener('pointerup', function (e) {
          if (!state.isDragging) return;
          state.isDragging = false;

          if (!state.dragMoved && state.pointerMode !== 'orbit') {
            const rect = canvas.getBoundingClientRect();
            const sx = e.clientX - rect.left;
            const sy = e.clientY - rect.top;
            const target = computeHoverTarget(sx, sy);
            if (target) {
              stopFillAnimation();
              const { a, b } = state;
              const cellIdx = idx(target.x, target.y, target.z, a, b);
              if (target.mode === 'add' && state.grid[cellIdx] === 0) {
                state.grid[cellIdx] = 1;
                state.placedCount++;
                playTick(440 + target.y * 28, 0.05);
              } else if (target.mode === 'erase' && state.grid[cellIdx] === 1) {
                state.grid[cellIdx] = 0;
                state.placedCount--;
                playTick(230, 0.05);
              }
              state.hoverTarget = computeHoverTarget(sx, sy);
              syncControlsFromState();
              renderAll();
            }
          }
        });

        canvas.addEventListener('pointerleave', function () {
          if (state.hoverTarget) {
            state.hoverTarget = null;
            document.getElementById('hoverStatusText').textContent =
              'Sürükleyerek 360° döndürün • Tekerlekle yakınlaştırın';
            drawScene();
          }
        });

        canvas.addEventListener('wheel', function (e) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.09 : 1 / 1.09;
          state.zoom = Math.max(0.55, Math.min(2.4, state.zoom * factor));
          drawScene();
        }, { passive: false });

        window.addEventListener('resize', function () {
          drawScene();
        });
      }

      // Initialize App with an inviting 4x3x3 prism containing 1 filled bottom layer (12 cubes)
      function init() {
        initGrid(4, 3, 3, false);
        addNCubesOrdered(12);
        bindEvents();
        syncControlsFromState();
        renderAll();
      }

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
      } else {
        init();
      }
    })();
