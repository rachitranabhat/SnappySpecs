"use strict";
var __esDecorate = (this && this.__esDecorate) || function (ctor, descriptorIn, decorators, contextIn, initializers, extraInitializers) {
    function accept(f) { if (f !== void 0 && typeof f !== "function") throw new TypeError("Function expected"); return f; }
    var kind = contextIn.kind, key = kind === "getter" ? "get" : kind === "setter" ? "set" : "value";
    var target = !descriptorIn && ctor ? contextIn["static"] ? ctor : ctor.prototype : null;
    var descriptor = descriptorIn || (target ? Object.getOwnPropertyDescriptor(target, contextIn.name) : {});
    var _, done = false;
    for (var i = decorators.length - 1; i >= 0; i--) {
        var context = {};
        for (var p in contextIn) context[p] = p === "access" ? {} : contextIn[p];
        for (var p in contextIn.access) context.access[p] = contextIn.access[p];
        context.addInitializer = function (f) { if (done) throw new TypeError("Cannot add initializers after decoration has completed"); extraInitializers.push(accept(f || null)); };
        var result = (0, decorators[i])(kind === "accessor" ? { get: descriptor.get, set: descriptor.set } : descriptor[key], context);
        if (kind === "accessor") {
            if (result === void 0) continue;
            if (result === null || typeof result !== "object") throw new TypeError("Object expected");
            if (_ = accept(result.get)) descriptor.get = _;
            if (_ = accept(result.set)) descriptor.set = _;
            if (_ = accept(result.init)) initializers.unshift(_);
        }
        else if (_ = accept(result)) {
            if (kind === "field") initializers.unshift(_);
            else descriptor[key] = _;
        }
    }
    if (target) Object.defineProperty(target, contextIn.name, descriptor);
    done = true;
};
var __runInitializers = (this && this.__runInitializers) || function (thisArg, initializers, value) {
    var useValue = arguments.length > 2;
    for (var i = 0; i < initializers.length; i++) {
        value = useValue ? initializers[i].call(thisArg, value) : initializers[i].call(thisArg);
    }
    return useValue ? value : void 0;
};
var __setFunctionName = (this && this.__setFunctionName) || function (f, name, prefix) {
    if (typeof name === "symbol") name = name.description ? "[".concat(name.description, "]") : "";
    return Object.defineProperty(f, "name", { configurable: true, value: prefix ? "".concat(prefix, " ", name) : name });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BadgeEarnedAnimation = void 0;
var __selfType = requireType("./Badge Animation");
function component(target) {
    target.getTypeName = function () { return __selfType; };
    if (target.prototype.hasOwnProperty("getTypeName"))
        return;
    Object.defineProperty(target.prototype, "getTypeName", {
        value: function () { return __selfType; },
        configurable: true,
        writable: true
    });
}
// BadgeEarnedAnimation.ts
// Badge "earned" animation — zooms from centre with full spin + burst rays.
// Lens Studio TypeScript — uses @component decorator pattern (no bare `script`).
//
// SCENE SETUP:
//   1. Attach this script to any SceneObject.
//   2. Wire badgeObject, raysObject, ringObject in the Inspector.
//   3. Enable playOnStart, or call  anim.api.play()  from another script.
//
// CALL FROM ANOTHER SCRIPT:
//   const anim = badgeSceneObject.getComponent("Component.ScriptComponent");
//   anim.api.play();
//   anim.api.reset();
let BadgeEarnedAnimation = (() => {
    let _classDecorators = [component];
    let _classDescriptor;
    let _classExtraInitializers = [];
    let _classThis;
    let _classSuper = BaseScriptComponent;
    var BadgeEarnedAnimation = _classThis = class extends _classSuper {
        constructor() {
            super();
            // ─── Inspector inputs ─────────────────────────────────────────────────
            this.badgeObject = this.badgeObject; // your badge image SceneObject
            this.raysObject = this.raysObject; // burst-ray sprite SceneObject
            this.ringObject = this.ringObject; // ring/circle SceneObject
            this.playOnStart = this.playOnStart;
            this.spinDegrees = this.spinDegrees; // total rotation on zoom-in
            this.badgeDuration = this.badgeDuration; // seconds for badge pop
            this.rayDuration = this.rayDuration; // seconds for ray burst
            this.ringDuration = this.ringDuration; // seconds for ring pulse
            // ─── Private state ────────────────────────────────────────────────────
            this.handles = [];
        }
        __initialize() {
            super.__initialize();
            // ─── Inspector inputs ─────────────────────────────────────────────────
            this.badgeObject = this.badgeObject; // your badge image SceneObject
            this.raysObject = this.raysObject; // burst-ray sprite SceneObject
            this.ringObject = this.ringObject; // ring/circle SceneObject
            this.playOnStart = this.playOnStart;
            this.spinDegrees = this.spinDegrees; // total rotation on zoom-in
            this.badgeDuration = this.badgeDuration; // seconds for badge pop
            this.rayDuration = this.rayDuration; // seconds for ray burst
            this.ringDuration = this.ringDuration; // seconds for ring pulse
            // ─── Private state ────────────────────────────────────────────────────
            this.handles = [];
        }
        // ─── Lifecycle ────────────────────────────────────────────────────────
        onAwake() {
            this.api.play = this.play.bind(this);
            this.api.reset = this.resetAll.bind(this);
            this.resetAll();
            if (this.playOnStart) {
                this.delay(0.3, () => this.play());
            }
        }
        // ─── Easing ───────────────────────────────────────────────────────────
        easeOut(t) {
            return 1 - Math.pow(1 - t, 3);
        }
        // Spring: zooms past 1.0 then settles — the "game badge" feel
        easeSpring(t) {
            if (t >= 1)
                return 1;
            return 1 - Math.exp(-5.5 * t) * Math.cos(7 * Math.PI * t);
        }
        lerp(a, b, t) {
            return a + (b - a) * t;
        }
        clamp01(v) {
            return Math.max(0, Math.min(1, v));
        }
        // ─── Transform helpers ────────────────────────────────────────────────
        setScale(obj, s) {
            if (!obj)
                return;
            obj.getTransform().setLocalScale(new vec3(s, s, s));
        }
        setRotateZ(obj, degrees) {
            if (!obj)
                return;
            const rad = degrees * (Math.PI / 180);
            obj.getTransform().setLocalRotation(quat.fromEulerAngles(0, 0, rad));
        }
        // Works on both Image (2D sprite) and RenderMeshVisual (3D mesh)
        setOpacity(obj, alpha) {
            if (!obj)
                return;
            const a = this.clamp01(alpha);
            const img = obj.getComponent("Component.Image");
            if (img && img.mainMaterial) {
                const c = img.mainMaterial.mainPass.baseColor;
                img.mainMaterial.mainPass.baseColor = new vec4(c.r, c.g, c.b, a);
                return;
            }
            const mesh = obj.getComponent("Component.RenderMeshVisual");
            if (mesh && mesh.mainMaterial) {
                const c = mesh.mainMaterial.mainPass.baseColor;
                mesh.mainMaterial.mainPass.baseColor = new vec4(c.r, c.g, c.b, a);
            }
        }
        // ─── Animation runner ─────────────────────────────────────────────────
        // Drives onFrame(t) every frame for `duration` seconds via UpdateEvent.
        // Calls onDone() when finished. Returns { cancel() } handle.
        animate(duration, onFrame, onDone) {
            let elapsed = 0;
            let finished = false;
            const ev = this.createEvent("UpdateEvent");
            ev.bind((_e) => {
                if (finished)
                    return;
                elapsed += getDeltaTime();
                let t = elapsed / duration;
                if (t >= 1) {
                    t = 1;
                    finished = true;
                }
                onFrame(t);
                if (finished) {
                    ev.enabled = false;
                    if (onDone)
                        onDone();
                }
            });
            return { cancel: () => { finished = true; ev.enabled = false; } };
        }
        // One-shot delay using DelayedCallbackEvent
        delay(seconds, cb) {
            const ev = this.createEvent("DelayedCallbackEvent");
            ev.reset(seconds);
            ev.bind(cb);
        }
        // ─── Cancel all active animations ────────────────────────────────────
        cancelAll() {
            for (const h of this.handles)
                h.cancel();
            this.handles = [];
        }
        // ─── Reset to fully hidden ────────────────────────────────────────────
        resetAll() {
            this.cancelAll();
            if (this.badgeObject) {
                this.setScale(this.badgeObject, 0);
                this.setRotateZ(this.badgeObject, -this.spinDegrees);
                this.setOpacity(this.badgeObject, 0);
            }
            if (this.raysObject) {
                this.setScale(this.raysObject, 0);
                this.setRotateZ(this.raysObject, 0);
                this.setOpacity(this.raysObject, 0);
            }
            if (this.ringObject) {
                this.setScale(this.ringObject, 0);
                this.setOpacity(this.ringObject, 0);
            }
        }
        // ─── Play ─────────────────────────────────────────────────────────────
        play() {
            this.resetAll();
            // Small delay so reset values propagate before animation starts
            this.delay(0.05, () => {
                // ── Phase 1: Badge zooms from scale(0) with spin ──────────────
                // spring easing → overshoots → settles at scale(1)
                // rotation eases from -spinDegrees → 0
                const h1 = this.animate(this.badgeDuration, (t) => {
                    const s = Math.max(0, this.easeSpring(t));
                    const rot = this.lerp(-this.spinDegrees, 0, this.easeOut(t));
                    const fade = this.clamp01(t * 6); // fast fade-in
                    this.setScale(this.badgeObject, s);
                    this.setRotateZ(this.badgeObject, rot);
                    this.setOpacity(this.badgeObject, fade);
                }, () => {
                    // Snap exact so floating point doesn't leave tiny offset
                    this.setScale(this.badgeObject, 1);
                    this.setRotateZ(this.badgeObject, 0);
                    this.setOpacity(this.badgeObject, 1);
                    // ── Phase 2: Burst rays expand and drift ──────────────
                    const h2 = this.animate(this.rayDuration, (t) => {
                        const s = this.easeOut(t) * 1.15;
                        const rot = t * 22; // slow clockwise drift
                        const alpha = t < 0.3
                            ? t / 0.3
                            : this.lerp(1, 0.1, (t - 0.3) / 0.7);
                        this.setScale(this.raysObject, s);
                        this.setRotateZ(this.raysObject, rot);
                        this.setOpacity(this.raysObject, alpha);
                    }, () => {
                        this.setScale(this.raysObject, 0);
                        this.setOpacity(this.raysObject, 0);
                    });
                    this.handles.push(h2);
                    // ── Phase 3: Ring expands and fades like a shockwave ──
                    const h3 = this.animate(this.ringDuration, (t) => {
                        this.setScale(this.ringObject, this.easeOut(t) * 1.6);
                        this.setOpacity(this.ringObject, 1 - this.easeOut(t));
                    }, () => {
                        this.setScale(this.ringObject, 0);
                        this.setOpacity(this.ringObject, 0);
                    });
                    this.handles.push(h3);
                    // ── Phase 4: Micro-bounce on badge after landing ───────
                    // A single sine arc — barely perceptible, makes it feel alive
                    const h4 = this.animate(0.35, (t) => {
                        this.setScale(this.badgeObject, 1 + Math.sin(t * Math.PI) * 0.07);
                    }, () => { this.setScale(this.badgeObject, 1); });
                    this.handles.push(h4);
                });
                this.handles.push(h1);
            });
        }
    };
    __setFunctionName(_classThis, "BadgeEarnedAnimation");
    (() => {
        const _metadata = typeof Symbol === "function" && Symbol.metadata ? Object.create(_classSuper[Symbol.metadata] ?? null) : void 0;
        __esDecorate(null, _classDescriptor = { value: _classThis }, _classDecorators, { kind: "class", name: _classThis.name, metadata: _metadata }, null, _classExtraInitializers);
        BadgeEarnedAnimation = _classThis = _classDescriptor.value;
        if (_metadata) Object.defineProperty(_classThis, Symbol.metadata, { enumerable: true, configurable: true, writable: true, value: _metadata });
        __runInitializers(_classThis, _classExtraInitializers);
    })();
    return BadgeEarnedAnimation = _classThis;
})();
exports.BadgeEarnedAnimation = BadgeEarnedAnimation;
//# sourceMappingURL=Badge%20Animation.js.map