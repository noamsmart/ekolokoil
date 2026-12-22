const GATE_DEPTH = 36020;
const OPEN_TIME = 235;
const CLOSE_TIME = 230;
const ENTER_BEAT = 60;
const EXIT_BEAT = 75;
const MAX_OPEN_TIME = 1360;
const FRAME_RX = 59;
const FRAME_RY = 74;

function clamp(value, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value));
}

function ease(value) {
  const p = clamp(value);
  return p * p * (3 - 2 * p);
}

function color(value, fallback) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? Number.parseInt(value.slice(1), 16)
    : fallback;
}

function diamond(g, x, y, radius, tint, alpha) {
  g.fillStyle(tint, alpha);
  g.fillTriangle(x, y - radius, x - radius * .38, y, x, y + radius);
  g.fillTriangle(x, y - radius, x + radius * .38, y, x, y + radius);
  g.fillTriangle(x - radius * .76, y, x, y - radius * .38, x + radius * .76, y);
  g.fillTriangle(x - radius * .76, y, x, y + radius * .38, x + radius * .76, y);
}

function star(g, x, y, size, tilt, tint) {
  const points = [];
  for (let i = 0; i < 10; i++) {
    const angle = tilt - Math.PI / 2 + i * Math.PI / 5;
    const radius = size * (i % 2 ? .54 : 1);
    points.push({ x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius });
  }
  g.fillStyle(tint, 1).fillPoints(points, true);
}

function companion(g, time, flash, direction) {
  const x = 57 + 5 * Math.cos(time * .012) + flash * 6;
  const y = -52 + 10 * Math.sin(time * .010 + direction) - flash * 7;
  const size = 13 + 2 * flash;
  const tilt = .26 * Math.sin(time * .015);

  g.fillStyle(0xfff3a0, .18).fillCircle(x, y, size + 5);
  star(g, x, y, size + 1.4, tilt, 0x9e6683);
  star(g, x, y, size, tilt, 0xffce79);
  star(g, x, y - 1.7, size * .79, tilt, 0xffe994);
  g.fillStyle(0xf49e9d, .92).fillEllipse(x - 4.7, y + 1.8, 3.3, 1.7);
  g.fillEllipse(x + 4.7, y + 1.8, 3.3, 1.7);
  g.fillStyle(0x50344e, 1).fillCircle(x - 2.7, y - .9, .95);
  if (flash > .65) g.lineStyle(1.35, 0x50344e, 1).lineBetween(x + 1.7, y - .6, x + 3.7, y - .6);
  else g.fillCircle(x + 2.7, y - .9, .95);
  g.lineStyle(1, 0x50344e, 1).beginPath();
  g.moveTo(x - 1.3, y + 1.2).lineTo(x, y + 2.2).lineTo(x + 1.3, y + 1.2).strokePath();
}

function leaf(g, x, y, angle, length, width, tint, vein) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const points = [];
  // A leaf widens past its base and tapers back down to the tip.
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const along = i <= 6 ? t * 2 : (1 - t) * 2;
    const edge = Math.sin(Math.PI * along) * width * (i <= 6 ? 1 : -1);
    points.push({ x: x + along * length * dx - edge * dy, y: y + along * length * dy + edge * dx });
  }
  g.fillStyle(tint).fillPoints(points, true);
  g.lineStyle(1.3, vein, .78).lineBetween(x, y, x + length * .70 * dx, y + length * .70 * dy);
}

function blossom(g, x, y, size, turn, tint) {
  g.fillStyle(0x4a315c, .34).fillCircle(x, y, size + 2);
  g.fillStyle(tint, 1);
  for (let i = 0; i < 5; i++) {
    const phase = turn + i * Math.PI * 2 / 5;
    g.fillCircle(x + Math.cos(phase) * size * .58, y + Math.sin(phase) * size * .58, size * .50);
  }
  g.fillStyle(0xffd986).fillCircle(x, y, size * .35);
  g.fillStyle(0xfff4cc).fillCircle(x - size * .09, y - size * .1, size * .13);
}

function swirl(g, angle, rx, ry, tint, opacity) {
  g.lineStyle(2.2, tint, opacity).beginPath();
  for (let i = 0; i < 18; i++) {
    const t = i / 17;
    const turn = angle + t * 2.0;
    const pull = 1 - .50 * t;
    const x = Math.cos(turn) * rx * pull;
    const y = Math.sin(turn) * ry * pull;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.strokePath();
}

function bodyBounds(avatar) {
  const b = avatar.bounds;
  // Avatar artwork is drawn relative to the same 30x106 anchor in its renderer.
  if (Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] > b[0] && b[3] > b[1]) {
    return [b[0] - 30, b[1] - 106, b[2] - 30, b[3] - 106];
  }
  return [-27, -108, 27, 4];
}

function clearOfPortal(position, portal, bounds, scale, rise) {
  const [left, top, right, bottom] = bounds;
  const centerY = portal.y - rise;
  const dx = Math.max(position.x + left - portal.x, portal.x - (position.x + right), 0);
  const dy = Math.max(position.y + top - centerY, centerY - (position.y + bottom), 0);
  const radiusX = FRAME_RX * scale + 6;
  const radiusY = FRAME_RY * scale + 6;
  return (dx / radiusX) ** 2 + (dy / radiusY) ** 2 >= 1;
}

function findWalk(world, home, direction, scale, rise, bounds, heading) {
  const floor = world.pf;
  if (typeof floor?.isWalkable !== 'function' || !floor.isWalkable(home.x, home.y)) return null;
  const view = world.cameras?.main?.worldView;
  const middle = view?.width > 100 ? view.centerX : ((floor.x0 ?? 0) + (floor.cols ?? 64) * (floor.tile ?? 15) / 2);
  const towardMiddle = home.x <= middle ? 1 : -1;
  const side = direction === 'out' ? towardMiddle : -towardMiddle;
  const directions = [[side, 0], [-side, 0], [side, -.55], [-side, -.55], [0, -1], [0, 1]];

  // Prefer a landing point with enough room for the whole outfit to leave the rim.
  for (const distance of [98, 112, 128, 142, 84, 68, 52, 38]) {
    for (const [dx, dy] of directions) {
      const length = Math.hypot(dx, dy);
      const x = Math.round(home.x + dx * distance * scale / length);
      const y = Math.round(home.y + dy * distance * scale / length);
      if (view?.width > 180 && view?.height > 160
          && (x < view.x + 27 || x > view.right - 27 || y < view.y + 70 || y > view.bottom - 20)) continue;
      if (![.25, .5, .75, 1].every(fraction =>
        floor.isWalkable(home.x + (x - home.x) * fraction, home.y + (y - home.y) * fraction))) continue;
      if (typeof floor.tilesClear === 'function' && !floor.tilesClear(home.x, home.y, x, y)) continue;
      const portal = { x, y };
      if (direction === 'in' && !clearOfPortal(home,portal,bounds,scale,rise)) continue;
      const start = direction === 'out' ? home : portal;
      const end = direction === 'out' ? portal : home;
      return {portal, start, end, face: heading(start.x, start.y, end.x, end.y)};
    }
  }
  return null;
}

export class RoomTeleportGate {
  constructor(world, avatar, direction, settings, heading) {
    this.world = world;
    this.a = avatar;
    this.roomId = world.roomId;
    this.direction = direction;
    this.elapsed = 0;
    this.baseDuration = clamp(Math.round((settings.durationMs || 1000) * .88), 740, 960);
    this.done = false;
    this.kept = false;
    this.hiddenBefore = Boolean(avatar.portalHidden);
    this.rimColor = color(settings.ringColor, 0xa7e67d);
    this.coreColor = color(settings.backColor, 0x6750a4);
    this.starColor = color(settings.particleColor, 0xfff2a8);
    this.creamColor = color(settings.flashColor, 0xfff4c4);
    this.scale = clamp((Number(avatar.scale) || 1) * (Number(settings.size) || 1.4) / 1.4, .72, 1.5);
    const poseHeight = Math.abs((avatar.bounds?.[3] ?? 0) - (avatar.bounds?.[1] ?? -112));
    this.rise = clamp(poseHeight * .5, 45, 78) * this.scale;
    this.home = {x:avatar.x, y:avatar.y};
    this.faceBefore = avatar.face;
    this.heading = heading;
    this.bounds = bodyBounds(avatar);
    this.walk = typeof avatar.setFace === 'function' && typeof heading === 'function'
      ? findWalk(world,this.home,direction,this.scale,this.rise,this.bounds,heading) : null;
    this.portal = this.walk?.portal ?? this.home;
    this.walkStart = direction === 'out' ? this.baseDuration * .19 : OPEN_TIME + 20;
    const distance = Math.hypot(this.home.x-this.portal.x,this.home.y-this.portal.y);
    this.walkTime = this.walk ? clamp(distance / (.205 * Math.sqrt(this.scale)), 265, 630) : 0;
    this.reachedEntranceAt = null;
    this.closeAt = null;
    this.exitClearAt = null;
    this.dissolving = false;
    this.heightDiff = avatar.heightDiff || 0;
    this.pose = {roomId: this.roomId, x: this.home.x, y: this.home.y};
    this.walkReleased = false;
    this.graphics = world.add.graphics().setDepth(Math.min(this.home.y,this.portal.y) - .25);
    this.foreground = world.add.graphics().setDepth(GATE_DEPTH);
    this.finished = new Promise(resolve => { this.resolveFinished = resolve; });
    this.onShutdown = () => this.end();
    world.events.once('shutdown', this.onShutdown);
    this.draw();
    this.watchdog = setTimeout(() => this.end(), MAX_OPEN_TIME + CLOSE_TIME + 280);
  }

  update(delta) {
    if (this.done) return;
    if (this.world.roomId !== this.roomId || this.a.destroyed) {
      this.end();
      return;
    }
    this.elapsed += delta;
    if (this.closeAt !== null && this.elapsed >= this.closeAt + CLOSE_TIME) {
      this.end();
      return;
    }
    this.draw();
    if (this.kept) this.a.update?.(delta / 1000);
  }

  releaseWalk(keepDirection = false) {
    if (this.a.portalWalk !== this.pose) return;
    this.a.portalWalk = null;
    this.walkReleased = true;
    if (this.a.destroyed) return;
    const leg = this.a.seg;
    if (leg) this.a.setFace(this.heading(this.a.x,this.a.y,leg.x1,leg.y1),true);
    else if (!this.a.path?.length) this.a.setFace(keepDirection ? this.walk.face : this.faceBefore,false);
  }

  stepAvatar() {
    const leaving = this.direction === 'out';
    if (!this.walk || this.walkReleased) return;
    // A real movement update takes priority over the arrival animation.
    if (!leaving && Math.hypot(this.a.x-this.home.x,this.a.y-this.home.y) > 3) {
      this.releaseWalk();
      this.walkReleased = true;
      return;
    }
    const p = clamp((this.elapsed - this.walkStart) / this.walkTime);
    const stride = .78 * p + .22 * ease(p);
    const {start:from,end:to,face} = this.walk;
    this.pose.x = from.x + (to.x - from.x) * stride;
    this.pose.y = from.y + (to.y - from.y) * stride;
    this.a.portalWalk = this.pose;
    const walking = this.elapsed >= this.walkStart && p < 1;
    if (this.a.face !== face || this.a.walking !== walking) this.a.setFace(face,walking);
    if (!leaving && p === 1) this.releaseWalk(true);
  }

  updateCrossing() {
    const time = this.elapsed;
    this.stepAvatar();
    if (this.direction === 'out') {
      const atCenter = this.walk
        ? Math.hypot(this.pose.x-this.portal.x,this.pose.y-this.portal.y) < .01
        : time >= OPEN_TIME + 130;
      if (atCenter) this.reachedEntranceAt ??= time;
      const entered = this.reachedEntranceAt !== null && time >= this.reachedEntranceAt + ENTER_BEAT;
      this.a.portalHidden = this.hiddenBefore || entered;
      if (entered) this.closeAt ??= time + 75;
      const pulseStart = this.reachedEntranceAt === null ? Infinity : this.reachedEntranceAt + ENTER_BEAT;
      return ease(1 - Math.abs(time - pulseStart) / 115) * Number(entered);
    }

    const revealed = this.walkReleased || time >= this.walkStart;
    this.a.portalHidden = this.hiddenBefore || !revealed;
    const position = this.a.portalWalk === this.pose ? this.pose : this.a;
    if (revealed && clearOfPortal(position,this.portal,this.bounds,this.scale,this.rise)) {
      this.exitClearAt ??= time;
      this.closeAt ??= this.exitClearAt + EXIT_BEAT;
    }
    if (this.closeAt === null && time >= (this.walk ? MAX_OPEN_TIME : OPEN_TIME + 335)) {
      // In a confined space, let the gate fade without folding over the avatar.
      this.dissolving = true;
      this.closeAt = time;
    }
    return revealed ? ease(1 - Math.abs(time - this.walkStart) / 120) : 0;
  }

  draw() {
    const g = this.graphics;
    const foreground = this.foreground;
    const time = this.elapsed;
    const leaving = this.direction === 'out';
    const flash = this.updateCrossing();
    const opening = ease(time / OPEN_TIME);
    const closing = this.closeAt === null ? 1 : 1 - ease((time - this.closeAt) / CLOSE_TIME);
    const open = Math.max(.06, this.dissolving ? opening : Math.min(opening, closing));
    // Fully settle the opening bounce before the character passes through the frame.
    const spring = .86 * Math.sin(Math.PI * opening) * Math.sin(time / 95);
    const turn = time * (leaving ? .006 : -.006);
    const sway = 3 * Math.sin(time * .012);

    const px = this.portal.x;
    const py = this.portal.y + this.heightDiff - this.rise - spring * 8;
    const sx = this.scale * open * (1 - .10 * spring);
    const sy = this.scale * open * (1 + .14 * spring);
    const opacity = clamp(.24 + open) * (this.dissolving ? closing : 1);
    for (const layer of [g,foreground]) {
      layer.clear().setPosition(px,py).setScale(sx,sy).setAlpha(opacity);
    }

    g.fillStyle(0x4b396f, .19).fillEllipse(0, 69, 99, 19);
    g.fillStyle(this.rimColor, .16 + flash * .10).fillEllipse(0, 0, 141, 163);

    // A rounded leaf frame with a lighter inset and a layered purple center.
    g.fillStyle(0x426948).fillEllipse(0, 1, 117, 147);
    g.fillStyle(this.rimColor).fillEllipse(0, -1, 112, 140);
    g.fillStyle(0xdceea9).fillEllipse(0, -2, 104, 133);
    g.fillStyle(0x486d54).fillEllipse(0, 0, 100, 127);
    g.fillStyle(this.coreColor).fillEllipse(0, -1, 96, 123);
    g.fillStyle(0x7e62b5).fillEllipse(-3, -4, 83, 112);
    g.fillStyle(0xb391dd, .66).fillEllipse(-8, -10, 66, 94);
    g.fillStyle(0xd0a8eb, .42 + flash * .22).fillEllipse(-7, -11, 47, 69);
    g.lineStyle(1.6, this.creamColor, .8).strokeEllipse(0, -1, 111, 140);
    swirl(g, turn, 39, 49, 0xf7c8fd, .73);
    swirl(g, turn + Math.PI, 32, 42, 0xc7f3ce, .68);
    if (flash > 0) foreground.fillStyle(this.creamColor, flash * (leaving ? .55 : .22))
      .fillEllipse(0, 0, 64 + flash * 25, 79 + flash * 29);

    // Sprout at the top and small flowers on either side of the gate.
    leaf(g, -6, -66, -2.33 - sway * .018, 31, 8.5, 0x86c67c, 0x477c56);
    leaf(g, -6, -66, -.86 + sway * .018, 34, 9, 0xb9e28f, 0x669a68);
    leaf(g, -48, 27, -2.45, 24, 6, 0xa4d881, 0x558369);
    leaf(g, 49, 22, -.74, 25, 6, 0xb7e594, 0x5b8764);
    leaf(g, 40, 45, .13, 21, 5.5, 0x85b976, 0x416a47);
    blossom(g, -49, 32, 8.3, -turn, 0xffc6d8);
    blossom(g, 50, 37, 7.4, turn, 0xdac3ff);
    blossom(g, 4, -69, 6.4, turn * .5, 0xffe5a3);
    companion(foreground, time, flash, leaving ? 1 : -1);

    for (let i = 0; i < 7; i++) {
      const phase = turn * .42 + i * Math.PI * 2 / 7;
      const twinkle = .65 + .35 * Math.sin(i * 1.7 + time * .012) ** 2;
      const x = Math.cos(phase) * (66 + 11 * flash);
      const y = Math.sin(phase) * (80 + 11 * flash);
      diamond(foreground, x, y, 2.6 + twinkle * 2.6, i % 2 ? this.starColor : 0xfad8fd, twinkle);
    }
  }

  end() {
    if (this.done) return;
    this.done = true;
    clearTimeout(this.watchdog);
    this.world.events.off('shutdown', this.onShutdown);
    this.graphics.destroy();
    this.foreground.destroy();
    this.releaseWalk(this.direction === 'in' && this.exitClearAt !== null);
    if (this.a.portalKeep === this) this.a.portalKeep = null;
    if (!this.a.destroyed) {
      if (this.kept) this.a.destroy();
      else this.a.portalHidden = this.hiddenBefore;
    }
    this.resolveFinished();
  }
}
