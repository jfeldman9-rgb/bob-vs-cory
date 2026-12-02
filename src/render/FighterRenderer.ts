import { ColorMatrixFilter, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { Fighter } from '../engine/Fighter';
import { GROUND_Y } from '../engine/constants';
import { FighterId, PoseName } from '../types/game';
import { FRAME_SETS, STAND_WORLD_H, frameUrl, pickFrame } from './FrameSets';
import { stripFlyingTie } from './tieFix';

/** Phone GPUs choke on a full set of 2048px RGBA frames. Desktop keeps them sharp. */
function maxTextureEdge(): number {
  if (typeof window === 'undefined') return 4096;
  const narrow = window.innerWidth < 900;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return narrow || coarse ? 1024 : 4096;
}

const SPRITE_PATHS: Record<FighterId, Record<PoseName, string>> = {
  bob: {
    idle: './assets/fighters/bob-idle.png',
    punch: './assets/fighters/bob-punch.png',
    kick: './assets/fighters/bob-kick.png',
    special: './assets/fighters/bob-special.png',
    crouch: './assets/fighters/bob-crouch.png',
    block: './assets/fighters/bob-block.png',
    hurt: './assets/fighters/bob-hurt.png',
  },
  cory: {
    idle: './assets/fighters/cory-idle.png',
    punch: './assets/fighters/cory-special.png',
    kick: './assets/fighters/cory-kick.png',
    special: './assets/fighters/cory-special.png',
    crouch: './assets/fighters/cory-block.png',
    block: './assets/fighters/cory-block.png',
    hurt: './assets/fighters/cory-hurt.png',
  },
};

export class FighterRenderer {
  public readonly container = new Container();
  private textures: Record<FighterId, Partial<Record<PoseName, Texture>>> = {
    bob: {},
    cory: {},
  };
  /** v2 painted frames keyed by frame name (see FrameSets.ts). */
  private frameTextures: Record<FighterId, Record<string, Texture>> = { bob: {}, cory: {} };

  private shadowGfx = new Graphics();
  private afterimageLayer = new Container();
  private ghosts: Sprite[] = [];
  private ghostUsed = 0;
  private spritePair: [Sprite, Sprite] = [new Sprite(), new Sprite()];
  private auraGfx = new Graphics();
  private debugGfx = new Graphics();
  private paletteFilters: [ColorMatrixFilter, ColorMatrixFilter] = [
    new ColorMatrixFilter(),
    new ColorMatrixFilter(),
  ];
  private preloadPromise: Promise<void> | null = null;

  constructor() {
    this.container.addChild(this.shadowGfx);
    this.container.addChild(this.afterimageLayer);
    this.container.addChild(this.auraGfx);
    for (let i = 0; i < 2; i++) {
      this.spritePair[i].anchor.set(0.5, 1.0);
      this.container.addChild(this.spritePair[i]);
    }
    this.container.addChild(this.debugGfx);
  }

  public preloadAll(): Promise<void> {
    if (!this.preloadPromise) this.preloadPromise = this.loadAll();
    return this.preloadPromise;
  }

  private async loadAll(): Promise<void> {
    const maxEdge = maxTextureEdge();
    const jobs: Array<{ run: () => Promise<void> }> = [];
    (['bob', 'cory'] as FighterId[]).forEach((fid) => {
      (Object.keys(SPRITE_PATHS[fid]) as PoseName[]).forEach((pose) => {
        const path = SPRITE_PATHS[fid][pose];
        jobs.push({
          run: async () => {
            const tex = await loadSprite(path, maxEdge, false);
            if (tex) this.textures[fid][pose] = tex;
          },
        });
      });
    });
    (Object.keys(FRAME_SETS) as FighterId[]).forEach((fid) => {
      const set = FRAME_SETS[fid]!;
      for (const [name, meta] of Object.entries(set)) {
        jobs.push({
          run: async () => {
            // Bob's painted frames carry the flying-tie coil. Cory has no v2 frames yet.
            const tex = await loadSprite(frameUrl(fid, meta), maxEdge, fid === 'bob');
            if (tex) this.frameTextures[fid][name] = tex;
          },
        });
      }
    });
    // A handful at a time: decoding every 2048px PNG at once spikes memory on Safari.
    const limit = maxEdge <= 1024 ? 3 : 6;
    let cursor = 0;
    const worker = async () => {
      while (cursor < jobs.length) {
        const job = jobs[cursor++];
        await job.run();
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, () => worker()));
  }

  public applyPalette(playerIndex: 0 | 1, fighter: Fighter): void {
    const pal = fighter.def.palettes[fighter.paletteIndex] ?? fighter.def.palettes[0];
    const f = this.paletteFilters[playerIndex];
    f.reset();
    if (pal.hueRotate !== 0) f.hue(pal.hueRotate, false);
    if (pal.saturate !== 1) f.saturate(pal.saturate - 1, true);
    if (pal.brightness !== 1) f.brightness(pal.brightness, true);
    this.spritePair[playerIndex].filters = pal.hueRotate === 0 && pal.saturate === 1 && pal.brightness === 1 ? [] : [f];
  }

  public render(fighters: [Fighter, Fighter], showHitboxes: boolean, globalTick: number): void {
    this.shadowGfx.clear();
    this.auraGfx.clear();
    this.debugGfx.clear();
    this.ghostUsed = 0;

    for (let i = 0; i < 2; i++) {
      const f = fighters[i];
      const sp = this.spritePair[i];
      const pose = f.getCurrentPose();
      const frameName = pickFrame(f, globalTick + i * 7);
      const frameTex = frameName ? this.frameTextures[f.id][frameName] : undefined;
      const frameMeta = frameName && frameTex ? FRAME_SETS[f.id]![frameName] : undefined;
      const tex = frameTex ?? this.textures[f.id][pose] ?? this.textures[f.id].idle;
      if (tex) {
        sp.texture = tex;
      }
      if (frameMeta) {
        // Painted v2 frame: anchor at the body pivot and feet baseline recorded by process-art.
        sp.anchor.set(frameMeta.pivotX / frameMeta.w, frameMeta.baselineY / frameMeta.h);
      } else {
        sp.anchor.set(0.5, 1.0);
      }

      // Soft contact shadow. Stretches a little with horizontal speed, lifts off when airborne.
      const airHeight = Math.max(0, GROUND_Y - f.y);
      const shadowScale = Math.max(0.28, 1 - airHeight / 340);
      const stretch = 1 + Math.min(0.55, Math.abs(f.vx) * 0.035);
      const sway = f.vx * 1.4;
      this.shadowGfx.ellipse(f.x + sway, GROUND_Y + 6, 96 * shadowScale * stretch, 22 * shadowScale);
      this.shadowGfx.fill({ color: 0x02060a, alpha: 0.38 * shadowScale });
      this.shadowGfx.ellipse(f.x + sway * 0.5, GROUND_Y + 2, 58 * shadowScale * stretch, 12 * shadowScale);
      this.shadowGfx.fill({ color: 0x000000, alpha: 0.55 * shadowScale });

      // Render afterimages (dashes / runway strut) from a small sprite pool.
      for (const ai of f.afterimages) {
        const aiTex = this.textures[f.id][ai.pose] ?? this.textures[f.id].idle;
        if (!aiTex) continue;
        const ghost = this.takeGhost();
        ghost.texture = aiTex;
        ghost.anchor.set(0.5, 1.0);
        ghost.x = ai.x;
        ghost.y = ai.y;
        ghost.scale.set(ai.facing * 0.5, 0.5);
        ghost.alpha = ai.alpha;
        ghost.tint = ai.tint;
        ghost.rotation = 0;
      }

      // Base sprite height ~270px in world coordinates (540px * 0.5)
      const v2Scale = frameMeta ? STAND_WORLD_H / frameMeta.standH : 0.52;
      let baseScaleX = v2Scale;
      let baseScaleY = v2Scale;
      let offsetY = 0;
      let offsetX = 0;
      let rot = 0;

      // Dynamic procedural animation polish per FSM state!
      if (f.state === 'idle') {
        const breath = Math.sin(globalTick * 0.09 + i * 2) * 0.015;
        // Relative so it reads the same for v1 (0.52) and v2 (~0.15) sprite scales.
        baseScaleY *= 1 + breath / 0.52;
        baseScaleX *= 1 - (breath * 0.6) / 0.52;
      } else if (f.state === 'walk_fwd' || f.state === 'walk_back') {
        const stride = Math.sin(globalTick * 0.28);
        offsetY = -Math.abs(stride) * 7;
        rot = (f.state === 'walk_fwd' ? 0.05 : -0.05) * f.facing;
      } else if ((f.state === 'crouch' || f.state === 'block_crouch') && !frameMeta) {
        // v1 sprites have no crouch art for every case, so squash; v2 crouch frames are painted crouched.
        baseScaleY *= f.id === 'cory' ? 0.78 : 0.86;
        baseScaleX *= 1.06;
      } else if (f.state === 'jump') {
        rot = f.vy * (frameMeta ? 0.003 : 0.008) * f.facing;
        if (!frameMeta) baseScaleY *= 1.04;
      } else if (f.state === 'attack' || f.state === 'fatal_blow') {
        const lunge = Math.sin(Math.min(1, f.moveFrame / 8) * Math.PI) * 14;
        offsetX = f.facing * lunge;
        baseScaleX *= 1.05;
      } else if (f.state === 'hitstun' || f.state === 'launch' || f.state === 'thrown') {
        // Painted reactions already lean. Extra rotation is only for the toss arc
        // and for the v1 fallback sprites, so we don't spin the tie off the body.
        if (f.state === 'thrown') {
          rot = -f.facing * Math.min(1.15, 0.35 + Math.abs(f.vx) * 0.03);
          offsetY = -18;
        } else if (!frameMeta) {
          rot = -f.facing * (f.state === 'launch' ? 0.34 : 0.14);
          offsetX = -f.facing * 8;
        } else if (f.state === 'launch') {
          rot = -f.facing * 0.18;
        }
      } else if (f.state === 'knockdown' || f.state === 'defeat') {
        rot = -f.facing * 1.38;
        offsetY = -28;
      } else if (f.state === 'dizzy') {
        rot = Math.sin(globalTick * 0.14) * 0.18;
        offsetX = Math.sin(globalTick * 0.14) * 10;
      } else if (f.state === 'parry') {
        rot = -f.facing * (f.id === 'bob' ? 0.32 : 0.12); // Bob's Matrix back-bend!
      } else if (f.state === 'victory' || f.state === 'taunt') {
        const glowCol = f.id === 'bob' ? 0x00ff7f : 0xff2ec4;
        this.auraGfx.circle(f.x, f.y - 135, 95 + Math.sin(globalTick * 0.15) * 12);
        this.auraGfx.fill({ color: glowCol, alpha: 0.18 });
      }

      // Restrained by Agent Bob Clone Grapple!
      if (f.restrainedFrames > 0) {
        this.auraGfx.rect(f.x - 58, f.y - 215, 116, 215);
        this.auraGfx.stroke({ width: 3, color: 0x00ff7f, alpha: 0.85 });
      }

      // Fatal Blow Ready red/gold pulse aura!
      if (f.canUseFatalBlow() && f.state !== 'defeat') {
        const pulse = 0.14 + Math.sin(globalTick * 0.22) * 0.08;
        this.auraGfx.ellipse(f.x, f.y - 125, 72, 130);
        this.auraGfx.fill({ color: 0xff2a55, alpha: pulse });
      }

      // Armor / Parry glow
      if (f.state === 'parry' || f.currentMove?.armor) {
        this.auraGfx.ellipse(f.x, f.y - 130, 82, 138);
        this.auraGfx.stroke({ width: 4, color: 0xffd700, alpha: 0.85 });
      }

      sp.x = f.x + offsetX;
      sp.y = f.y + offsetY;
      sp.scale.set(f.facing * baseScaleX, baseScaleY);
      sp.rotation = rot;

      // Hit-flash whiteout / low-HP slight tint
      if (f.hitFlashFrames > 0) {
        sp.tint = f.hitFlashFrames % 2 === 0 ? 0xff7777 : 0xffffff;
      } else if (f.state === 'flawless_block') {
        sp.tint = 0x7dd3fc;
      } else if (f.state === 'up_block') {
        sp.tint = 0xd8b4fe;
      } else {
        sp.tint = 0xffffff;
      }

      if (showHitboxes) {
        const pb = f.getPushbox();
        this.debugGfx.rect(pb.x, pb.y, pb.w, pb.h);
        this.debugGfx.stroke({ width: 2, color: 0xfacc15, alpha: 0.8 });

        const hurt = f.getHurtbox();
        this.debugGfx.rect(hurt.x, hurt.y, hurt.w, hurt.h);
        this.debugGfx.fill({ color: 0x22c55e, alpha: 0.16 });
        this.debugGfx.stroke({ width: 2, color: 0x22c55e, alpha: 0.9 });

        const hit = f.getActiveHitbox();
        if (hit) {
          this.debugGfx.rect(hit.x, hit.y, hit.w, hit.h);
          this.debugGfx.fill({ color: 0xef4444, alpha: 0.35 });
          this.debugGfx.stroke({ width: 2.5, color: 0xef4444, alpha: 1 });
        }
      }
    }

    for (let g = this.ghostUsed; g < this.ghosts.length; g++) this.ghosts[g].visible = false;
  }

  private takeGhost(): Sprite {
    let ghost = this.ghosts[this.ghostUsed];
    if (!ghost) {
      ghost = new Sprite();
      ghost.anchor.set(0.5, 1);
      this.ghosts.push(ghost);
      this.afterimageLayer.addChild(ghost);
    }
    ghost.visible = true;
    this.ghostUsed++;
    return ghost;
  }
}

async function loadSprite(url: string, maxEdge: number, fixTie: boolean): Promise<Texture | null> {
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) return null;

    const full = document.createElement('canvas');
    full.width = sw;
    full.height = sh;
    const ctx = full.getContext('2d', { willReadFrequently: fixTie });
    if (!ctx) return Texture.from(img);
    ctx.drawImage(img, 0, 0);
    if (fixTie) {
      const image = ctx.getImageData(0, 0, sw, sh);
      if (stripFlyingTie(image.data, sw, sh) > 0) ctx.putImageData(image, 0, 0);
    }

    const longest = Math.max(sw, sh);
    if (longest <= maxEdge) return Texture.from(full);

    const scale = maxEdge / longest;
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(sw * scale));
    small.height = Math.max(1, Math.round(sh * scale));
    const sctx = small.getContext('2d');
    if (!sctx) return Texture.from(full);
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(full, 0, 0, small.width, small.height);
    return Texture.from(small);
  } catch {
    return null;
  }
}
