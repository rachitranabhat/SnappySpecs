// VoicePinchController2.js
// Report scene — voice pinch + badge earned animation + Snappy idle antics.
// Snappy orbits in a circle facing the direction he is moving, and jumps randomly.

//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev"
//@input SceneObject kittyObject
//@input SceneObject badgeObject
//@input float badgeScale = 1.0
//@input Component.Text scanText
//@input Component.Text statusText
//@input Component.AudioComponent audioOutput
//@input Asset.TextToSpeechModule ttsAsset

var SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
var asrModule = require("LensStudio:AsrModule");

var HARDCODED_REPORT = '{"report":{"metadata":{"date_reported":"2026-03-20","ordering_provider":"Dr. Jane Smith, MD","patient":{"name":"John Doe","age":40,"sex":"Male","blood_type":"O+"}},"panels":[{"panel_name":"Complete Blood Count (CBC)","tests":[{"name":"White Blood Cells","value":6.8,"unit":"10u/uL","status":"Normal"},{"name":"Red Blood Cells","value":4.9,"unit":"10u/uL","status":"Normal"},{"name":"Hemoglobin","value":14.8,"unit":"g/dL","status":"Normal"},{"name":"Platelets","value":220,"unit":"10u/uL","status":"Normal"}]},{"panel_name":"Lipid Panel","tests":[{"name":"Total Cholesterol","value":185,"unit":"mg/dL","status":"Normal"},{"name":"HDL Cholesterol","value":55,"unit":"mg/dL","status":"Normal"},{"name":"LDL Cholesterol","value":110,"unit":"mg/dL","status":"Normal"},{"name":"Triglycerides","value":130,"unit":"mg/dL","status":"Normal"}]}],"overall_interpretation":"All results fall within normal ranges."}}';

// ─── States ───────────────────────────────────────────────────────────────────
var STATE_IDLE      = "idle";
var STATE_LOADING   = "loading";
var STATE_SPEAKING  = "speaking";
var STATE_READY     = "ready";
var STATE_RECORDING = "recording";
var STATE_THINKING  = "thinking";
var currentState    = STATE_IDLE;

// ─── Session variables ────────────────────────────────────────────────────────
var sessionId         = "session_" + Date.now();
var isWaitingForReply = false;
var isRecording       = false;
var latestTranscript  = "";
var finalTranscript   = "";
var reportLoaded      = false;

// ─── Badge state ──────────────────────────────────────────────────────────────
var badgeHandles = [];

// ─── Snappy idle state ────────────────────────────────────────────────────────
var snappyIdleActive  = false;
var snappyIdleHandle  = null;
var snappyIdleTimerEv = null;
var snappyBasePos     = null;   // home position — Snappy returns here after each trick
var snappyBaseScale   = null;   // home scale   — always restored after jump

// ═════════════════════════════════════════════════════════════════════════════
// EASING / MATH
// ═════════════════════════════════════════════════════════════════════════════

function easeOut(t)   { return 1 - Math.pow(1 - t, 3); }
function easeInOut(t) { return t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t+2,3)/2; }
function easeSpring(t) {
    if (t >= 1) return 1;
    return 1 - Math.exp(-5.5 * t) * Math.cos(7 * Math.PI * t);
}
function lerpVal(a, b, t) { return a + (b - a) * t; }
function clamp01(v)       { return Math.max(0, Math.min(1, v)); }
function randRange(min, max) { return min + Math.random() * (max - min); }

// ═════════════════════════════════════════════════════════════════════════════
// GENERIC ANIMATION RUNNER
// ═════════════════════════════════════════════════════════════════════════════

function runAnim(duration, onFrame, onDone) {
    var elapsed  = 0;
    var finished = false;
    var ev = script.createEvent("UpdateEvent");
    ev.bind(function() {
        if (finished) return;
        elapsed += getDeltaTime();
        var t = elapsed / duration;
        if (t >= 1) { t = 1; finished = true; }
        onFrame(t);
        if (finished) {
            ev.enabled = false;
            if (onDone) onDone();
        }
    });
    return { cancel: function() { finished = true; ev.enabled = false; } };
}

function scheduleDelay(seconds, cb) {
    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(seconds);
    ev.bind(cb);
    return ev;
}

// ═════════════════════════════════════════════════════════════════════════════
// SNAPPY IDLE ANTICS
// ═════════════════════════════════════════════════════════════════════════════

function snappyStartIdle() {
    if (!script.kittyObject) return;
    snappyIdleActive = true;
    var t = script.kittyObject.getTransform();
    snappyBasePos   = t.getLocalPosition();
    snappyBaseScale = t.getLocalScale();   // capture real scale so jump always restores it
    snappyScheduleNextTrick();
}

function snappyStopIdle() {
    snappyIdleActive = false;

    if (snappyIdleHandle)  { snappyIdleHandle.cancel();          snappyIdleHandle  = null; }
    if (snappyIdleTimerEv) { snappyIdleTimerEv.enabled = false;  snappyIdleTimerEv = null; }

    // Always restore position AND scale so no glitch is left behind
    if (script.kittyObject) {
        var t = script.kittyObject.getTransform();
        if (snappyBasePos)   t.setLocalPosition(snappyBasePos);
        if (snappyBaseScale) t.setLocalScale(snappyBaseScale);
    }
}

function snappyScheduleNextTrick() {
    if (!snappyIdleActive) return;
    var wait = randRange(3.5, 7.0);
    snappyIdleTimerEv = scheduleDelay(wait, function() {
        snappyIdleTimerEv = null;
        if (!snappyIdleActive) return;
        snappyDoTrick();
    });
}

function snappyDoTrick() {
    if (!snappyIdleActive || !script.kittyObject) return;
    var t = script.kittyObject.getTransform();
    snappyBasePos   = t.getLocalPosition();
    snappyBaseScale = t.getLocalScale();

    var roll = Math.random();
    if (roll < 0.33) {
        snappyDoCircle();
    } else if (roll < 0.66) {
        snappyDoSpin();
    } else {
        snappyDoJump();
    }
}

// ── Circle trick ──────────────────────────────────────────────────────────────
// Snappy orbits one full ellipse around his base position.
// His Z rotation tracks the tangent of the orbit so he looks like
// he is facing where he is going at every point.
//
// Fixes vs previous version:
//   • Radius increased to 12–18 units (was 4–7) — more visible in AR space
//   • Duration increased to 1.8s (was 0.9s) — feels deliberate, not frantic
//   • Rotation: at each frame we compute the tangent angle of the ellipse
//     and apply it via setLocalRotation so Snappy faces his travel direction
//   • At the end we restore the original rotation (0 = facing screen)

function snappyDoCircle() {
    var base     = snappyBasePos;
    var radius   = randRange(3.0, 6.0);  // tune this to adjust orbit size
    var dir      = Math.random() < 0.5 ? 1 : -1;
    var duration = 2.2;

    var originalRot = script.kittyObject.getTransform().getLocalRotation();

    // startAngle = Math.PI so at t=0, Snappy is at (base.x - radius, base.y, base.z)
    // which is directly behind him — no sideways snap to start the orbit.
    // He then sweeps through his base position at t=0.5 and returns cleanly at t=1.
    var startAngle = Math.PI;

    snappyIdleHandle = runAnim(duration,
        function(t) {
            if (!snappyIdleActive) return;

            var progress = easeInOut(t);
            var angle    = startAngle + dir * progress * Math.PI * 2;

            // Horizontal orbit — X and Z, Y locked
            var px = base.x + Math.cos(angle) * radius;
            var pz = base.z + Math.sin(angle) * radius;
            script.kittyObject.getTransform().setLocalPosition(new vec3(px, base.y, pz));

            // Y-axis rotation tracks tangent so Snappy faces travel direction
            var facingY = Math.atan2(-Math.sin(angle) * dir, Math.cos(angle) * dir);
            script.kittyObject.getTransform().setLocalRotation(
                quat.fromEulerAngles(0, facingY, 0)
            );
        },
        function() {
            if (script.kittyObject) {
                var tr = script.kittyObject.getTransform();
                tr.setLocalPosition(snappyBasePos);
                tr.setLocalRotation(originalRot);
            }
            snappyIdleHandle = null;
            snappyScheduleNextTrick();
        }
    );
}

// ── Jump trick ────────────────────────────────────────────────────────────────
// Snappy pops up, hangs, then lands with a squash-stretch.
// Fix: scale is ALWAYS restored to snappyBaseScale at the end,
//      and the squash is bounded so it can never result in a net scale > base.

// Spin trick: Snappy spins on his own Y axis 1-3 full rotations in place.
function snappyDoSpin() {
    var originalRot = script.kittyObject.getTransform().getLocalRotation();
    var spins       = Math.floor(randRange(3, 6));
    var dir         = Math.random() < 0.5 ? 1 : -1;
    var totalRad    = dir * spins * Math.PI * 2;
    var duration    = 0.5 + spins * 0.25;

    snappyIdleHandle = runAnim(duration,
        function(t) {
            if (!snappyIdleActive) return;
            var angle = easeInOut(t) * totalRad;
            script.kittyObject.getTransform().setLocalRotation(
                quat.fromEulerAngles(0, angle, 0)
            );
        },
        function() {
            if (script.kittyObject) {
                script.kittyObject.getTransform().setLocalRotation(originalRot);
            }
            snappyIdleHandle = null;
            snappyScheduleNextTrick();
        }
    );
}

function snappyDoJump() {
    var base       = snappyBasePos;
    var baseScale  = snappyBaseScale;
    var jumpHeight = randRange(8.0, 12.0);
    var duration   = 0.75;

    snappyIdleHandle = runAnim(duration,
        function(t) {
            if (!snappyIdleActive) return;

            // Arc: rise for first 40%, fall for remaining 60%
            var offsetY;
            if (t < 0.4) {
                offsetY = easeOut(t / 0.4) * jumpHeight;
            } else {
                offsetY = lerpVal(jumpHeight, 0, easeOut((t - 0.4) / 0.6));
            }

            script.kittyObject.getTransform().setLocalPosition(
                new vec3(base.x, base.y + offsetY, base.z)
            );

            // Squash only in the last 15% of the animation (landing moment)
            // Scale is always expressed as a multiplier on top of baseScale
            // so it can never accidentally grow Snappy larger than his real size.
            if (t > 0.85) {
                var landT  = (t - 0.85) / 0.15;           // 0 → 1 during landing
                var squash = Math.sin(landT * Math.PI);    // arc: 0→peak→0
                var sx = baseScale.x * (1.0 + squash * 0.18);   // widen slightly
                var sy = baseScale.y * (1.0 - squash * 0.15);   // squish slightly
                script.kittyObject.getTransform().setLocalScale(new vec3(sx, sy, baseScale.z));
            } else {
                // Make sure scale is clean during the rise and fall
                script.kittyObject.getTransform().setLocalScale(baseScale);
            }
        },
        function() {
            // Always hard-restore both position and scale — no glitch possible
            if (script.kittyObject) {
                var t2 = script.kittyObject.getTransform();
                t2.setLocalPosition(snappyBasePos);
                t2.setLocalScale(snappyBaseScale);
            }
            snappyIdleHandle = null;
            snappyScheduleNextTrick();
        }
    );
}

// ═════════════════════════════════════════════════════════════════════════════
// BADGE HELPERS
// ═════════════════════════════════════════════════════════════════════════════

function badgeSetScale(s) {
    if (!script.badgeObject) return;
    script.badgeObject.getTransform().setLocalScale(new vec3(s, s, s));
}

function badgeSetRotateZ(degrees) {
    if (!script.badgeObject) return;
    script.badgeObject.getTransform().setLocalRotation(
        quat.fromEulerAngles(0, 0, degrees * (Math.PI / 180))
    );
}

function badgeSetOpacity(alpha) {
    if (!script.badgeObject) return;
    var a = clamp01(alpha);
    var img = script.badgeObject.getComponent("Component.Image");
    if (img && img.mainMaterial) {
        var c = img.mainMaterial.mainPass.baseColor;
        img.mainMaterial.mainPass.baseColor = new vec4(c.r, c.g, c.b, a);
        return;
    }
    var mesh = script.badgeObject.getComponent("Component.RenderMeshVisual");
    if (mesh && mesh.mainMaterial) {
        var c2 = mesh.mainMaterial.mainPass.baseColor;
        mesh.mainMaterial.mainPass.baseColor = new vec4(c2.r, c2.g, c2.b, a);
    }
}

function badgeCancelAll() {
    for (var i = 0; i < badgeHandles.length; i++) badgeHandles[i].cancel();
    badgeHandles = [];
}

function badgeReset() {
    badgeCancelAll();
    badgeSetScale(0);
    badgeSetRotateZ(-540);
    badgeSetOpacity(0);
}

function badgePopIn(onComplete) {
    badgeReset();
    var targetScale = script.badgeScale || 1.0;

    snappyStopIdle();
    if (script.kittyObject) script.kittyObject.enabled = false;

    scheduleDelay(0.05, function() {

        var h1 = runAnim(0.75,
            function(t) {
                badgeSetScale(Math.max(0, easeSpring(t)) * targetScale);
                badgeSetRotateZ(lerpVal(-540, 0, easeOut(t)));
                badgeSetOpacity(clamp01(t * 6));
            },
            function() {
                badgeSetScale(targetScale);
                badgeSetRotateZ(0);
                badgeSetOpacity(1);

                var h2 = runAnim(0.35,
                    function(t) {
                        badgeSetScale(targetScale * (1 + Math.sin(t * Math.PI) * 0.07));
                    },
                    function() {
                        badgeSetScale(targetScale);

                        scheduleDelay(2.5, function() {

                            var h3 = runAnim(0.4,
                                function(t) {
                                    var p = easeOut(t);
                                    badgeSetScale(lerpVal(targetScale, 0, p));
                                    badgeSetOpacity(lerpVal(1, 0, p));
                                },
                                function() {
                                    badgeReset();
                                    if (script.kittyObject) script.kittyObject.enabled = true;
                                    if (onComplete) onComplete();
                                }
                            );
                            badgeHandles.push(h3);
                        });
                    }
                );
                badgeHandles.push(h2);
            }
        );
        badgeHandles.push(h1);
    });
}

// ═════════════════════════════════════════════════════════════════════════════
// INIT
// ═════════════════════════════════════════════════════════════════════════════

script.createEvent("OnStartEvent").bind(function() {
    print("App started. Session: " + sessionId);

    if (script.kittyObject) script.kittyObject.enabled = false;
    badgeReset();

    try {
        var rightHand = SIK.HandInputData.getHand("right");
        if (rightHand) {
            rightHand.onPinchDown.add(onPinchDown);
            rightHand.onPinchUp.add(onPinchUp);
            print("Gestures ready");
        }
    } catch(e) { print("Hand init error: " + e); }

    currentState = STATE_IDLE;
    setText(script.scanText, "");
    setText(script.statusText, "Point at your report");

    global.markerFound = false;
    var markerCheckEvent = script.createEvent("UpdateEvent");
    markerCheckEvent.bind(function() {
        if (global.markerFound && currentState === STATE_IDLE) {
            markerCheckEvent.enabled = false;
            currentState = STATE_LOADING;
            setText(script.statusText, "Report found! Loading...");
            loadReport(HARDCODED_REPORT);
        }
    });
});

// ═════════════════════════════════════════════════════════════════════════════
// GESTURES
// ═════════════════════════════════════════════════════════════════════════════

function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);
    if (currentState === STATE_READY) enterRecordingState();
}

function onPinchUp() {
    print("Pinch UP — state: " + currentState);
    if (currentState === STATE_RECORDING) stopASRAndSend();
}

// ═════════════════════════════════════════════════════════════════════════════
// LOAD REPORT
// ═════════════════════════════════════════════════════════════════════════════

function loadReport(qrData) {
    print("Calling /load-report...");
    var payload = JSON.stringify({ sessionId: sessionId, reportData: qrData });

    script.internetModule.fetch(script.backendUrl + "/load-report", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: payload
    }).then(function(r) { return r.text(); })
    .then(function(responseText) {
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.opening) {
                reportLoaded = true;
                enterSpeakingState(parsed.chunks || [parsed.opening], true);
            } else {
                setText(script.statusText, "Error loading report. Pinch to retry.");
                currentState = STATE_IDLE;
            }
        } catch(e) {
            print("load-report parse error: " + e);
            setText(script.statusText, "Error. Pinch to retry.");
            currentState = STATE_IDLE;
        }
    }).catch(function(e) {
        print("load-report network error: " + e);
        setText(script.statusText, "Network error. Pinch to retry.");
        currentState = STATE_IDLE;
    });
}

// ═════════════════════════════════════════════════════════════════════════════
// SPEAKING STATE
// ═════════════════════════════════════════════════════════════════════════════

function enterSpeakingState(chunks, isOpeningReport) {
    currentState = STATE_SPEAKING;
    print("State: SPEAKING — " + chunks.length + " chunks | opening=" + !!isOpeningReport);

    if (script.kittyObject) script.kittyObject.enabled = true;
    setText(script.scanText, "");
    setText(script.statusText, "");

    snappyStartIdle();

    speakChunks(chunks, 0, function() {
        if (isOpeningReport) {
            print("Opening report done — triggering badge");
            badgePopIn(function() { enterReadyState(); });
        } else {
            enterReadyState();
        }
    });
}

function speakChunks(chunks, index, onAllDone) {
    if (index >= chunks.length) { if (onAllDone) onAllDone(); return; }
    var chunk = chunks[index];
    print("Speaking chunk " + (index+1) + "/" + chunks.length + ": " + chunk);
    speakText(chunk, function() {
        retryAfterDelay(0.05, function() { speakChunks(chunks, index + 1, onAllDone); });
    });
}

// ═════════════════════════════════════════════════════════════════════════════
// READY STATE
// ═════════════════════════════════════════════════════════════════════════════

function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY");
    snappyStopIdle();
    if (script.kittyObject) script.kittyObject.enabled = true;
    setText(script.statusText, "Pinch to ask a question");
}

// ═════════════════════════════════════════════════════════════════════════════
// RECORDING STATE
// ═════════════════════════════════════════════════════════════════════════════

function enterRecordingState() {
    currentState     = STATE_RECORDING;
    isRecording      = true;
    latestTranscript = "";
    finalTranscript  = "";
    print("State: RECORDING");
    setText(script.statusText, "Listening...");

    try {
        var opts = AsrModule.AsrTranscriptionOptions.create();
        opts.silenceUntilTerminationMs = 500;
        opts.mode = AsrModule.AsrMode.HighAccuracy;

        opts.onTranscriptionUpdateEvent.add(function(e) {
            latestTranscript = e.text || "";
            if (e.isFinal) finalTranscript = e.text || "";
        });

        opts.onTranscriptionErrorEvent.add(function(code) {
            print("ASR error: " + code);
            isRecording = false;
            if (currentState === STATE_RECORDING) enterReadyState();
        });

        asrModule.startTranscribing(opts);
    } catch(e) {
        print("ASR start error: " + e);
        isRecording = false;
        if (currentState === STATE_RECORDING) enterReadyState();
    }
}

function stopASRAndSend() {
    if (!isRecording) return;
    isRecording = false;

    var text = (finalTranscript || latestTranscript || "").trim();
    print("Transcript: " + text);

    try {
        asrModule.stopTranscribing().catch(function(e) { print("ASR stop error: " + e); });
    } catch(e) { print("ASR stop exception: " + e); }

    if (text !== "") {
        currentState = STATE_THINKING;
        setText(script.statusText, "Thinking...");
        sendToBackend(text);
    } else {
        enterReadyState();
    }
}

// ═════════════════════════════════════════════════════════════════════════════
// BACKEND
// ═════════════════════════════════════════════════════════════════════════════

function sendToBackend(text) {
    if (isWaitingForReply) return;
    isWaitingForReply = true;

    var payload = JSON.stringify({ sessionId: sessionId, transcript: text });

    script.internetModule.fetch(script.backendUrl + "/voice-to-gpt", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: payload
    }).then(function(r) { return r.text(); })
    .then(function(responseText) {
        var parsed = null;
        try { parsed = JSON.parse(responseText); } catch(e) { print("parse error: " + e); }
        isWaitingForReply = false;
        if (parsed && parsed.ok && parsed.reply) {
            enterSpeakingState(parsed.chunks || [parsed.reply], false);
        } else {
            enterReadyState();
        }
    }).catch(function(e) {
        print("voice-to-gpt error: " + e);
        isWaitingForReply = false;
        enterReadyState();
    });
}

// ═════════════════════════════════════════════════════════════════════════════
// TTS
// ═════════════════════════════════════════════════════════════════════════════

function speakText(text, onComplete) {
    if (!script.ttsAsset) { if (onComplete) onComplete(); return; }

    var cleaned = text.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    var opts = TextToSpeech.Options.create();
    try { opts.voiceName = TextToSpeech.VoiceNames.Sasha; } catch(e) {}

    script.ttsAsset.synthesize(cleaned, opts,
        function(audioTrack) {
            try {
                script.audioOutput.audioTrack = audioTrack;
                var duration = Math.max(1.5, cleaned.split(" ").length * 0.38);
                script.audioOutput.play(1);
                retryAfterDelay(duration, function() { if (onComplete) onComplete(); });
            } catch(e) { if (onComplete) onComplete(); }
        },
        function(error, desc) {
            print("TTS error: " + error + " — " + desc);
            if (onComplete) onComplete();
        }
    );
}

// ═════════════════════════════════════════════════════════════════════════════
// HELPERS
// ═════════════════════════════════════════════════════════════════════════════

function setText(component, value) {
    if (component) { try { component.text = value; } catch(e) {} }
}

function retryAfterDelay(seconds, callback) {
    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(seconds);
    ev.bind(function() { if (callback) callback(); });
}