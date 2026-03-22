// VoicePinchController2.js
// Report scene — voice pinch + badge + Snappy idle antics.
// Chunk playback: all chunks are synthesized in parallel first,
// then played back-to-back from a buffer with no synthesis gap between them.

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
var isRecording         = false;
var latestTranscript    = "";   // current in-progress segment (not yet final)
var finalTranscript     = "";   // last completed sentence from ASR
var accumulatedTranscript = ""; // full multi-sentence buffer — appended on each isFinal
var reportLoaded      = false;

// ─── Playback guard ───────────────────────────────────────────────────────────
// Prevents any new speakChunks call from starting while one is already running.
// Also used to cancel mid-playback if state changes.
var isSpeakingActive  = false;
var speakAbortFlag    = false;   // set to true to stop current playback chain

// ─── Badge state ──────────────────────────────────────────────────────────────
var badgeHandles = [];

// ─── Snappy idle state ────────────────────────────────────────────────────────
var snappyIdleActive  = false;
var snappyIdleHandle  = null;
var snappyIdleTimerEv = null;
var snappyBasePos     = null;
var snappyBaseScale   = null;

// ═════════════════════════════════════════════════════════════════════════════
// EASING / MATH
// ═════════════════════════════════════════════════════════════════════════════

function easeOut(t)   { return 1 - Math.pow(1 - t, 3); }
function easeInOut(t) { return t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t+2,3)/2; }
function easeSpring(t) {
    if (t >= 1) return 1;
    return 1 - Math.exp(-5.5 * t) * Math.cos(7 * Math.PI * t);
}
function lerpVal(a, b, t)    { return a + (b - a) * t; }
function clamp01(v)          { return Math.max(0, Math.min(1, v)); }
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
// TTS SYNTHESIS — single chunk → audioTrack via callback
// ═════════════════════════════════════════════════════════════════════════════

function synthesizeChunk(text, onSuccess, onFail) {
    if (!script.ttsAsset) { onFail("no ttsAsset"); return; }

    var cleaned = text.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    if (cleaned === "") { onFail("empty text"); return; }

    var opts = TextToSpeech.Options.create();
    try { opts.voiceName = TextToSpeech.VoiceNames.Sasha; } catch(e) {}

    script.ttsAsset.synthesize(cleaned, opts,
        function(audioTrack) { onSuccess(audioTrack, cleaned); },
        function(err, desc)  { onFail(err + " " + desc); }
    );
}

// ═════════════════════════════════════════════════════════════════════════════
// CHUNK PLAYBACK SYSTEM
// ─────────────────────────────────────────────────────────────────────────────
// How it works:
//   1. synthesizeAll()  — fires all TTS synthesis calls in PARALLEL immediately.
//                         Each result is stored in audioBuffer[index] as soon as
//                         it arrives. synthesizedCount tracks how many are done.
//   2. playFromBuffer() — called once all chunks are synthesized.
//                         Plays audioBuffer[0], waits for it to finish,
//                         plays audioBuffer[1], etc. No synthesis delay between
//                         chunks — they are all already in memory.
//   3. speakAbortFlag   — set to true by stopSpeaking() to cancel mid-playback.
//   4. Overlap guard    — isSpeakingActive blocks any new call until the current
//                         chain fully completes or is aborted.
// ═════════════════════════════════════════════════════════════════════════════

function speakChunks(chunks, onAllDone) {
    // Hard guard — never allow two playback chains at once
    if (isSpeakingActive) {
        print("speakChunks: already speaking — aborting previous");
        stopSpeaking();
    }

    if (!chunks || chunks.length === 0) {
        if (onAllDone) onAllDone();
        return;
    }

    isSpeakingActive = true;
    speakAbortFlag   = false;

    var total         = chunks.length;
    var audioBuffer   = new Array(total);   // audioBuffer[i] = { track, duration }
    var synthesized   = new Array(total);   // synthesized[i] = true when ready
    var synthesizedCount = 0;

    print("Pre-synthesizing " + total + " chunk(s) in parallel...");

    // Synthesize all chunks simultaneously
    for (var i = 0; i < total; i++) {
        (function(idx) {
            synthesizeChunk(chunks[idx],
                function(audioTrack, cleanedText) {
                    if (speakAbortFlag) return;   // aborted before this came back

                    // Estimate duration — use audioTrack.duration if available
                    var dur;
                    try {
                        dur = (audioTrack.duration && audioTrack.duration > 0)
                            ? audioTrack.duration
                            : Math.max(1.2, cleanedText.split(" ").length * 0.38);
                    } catch(e) {
                        dur = Math.max(1.2, cleanedText.split(" ").length * 0.38);
                    }

                    audioBuffer[idx]  = { track: audioTrack, duration: dur };
                    synthesized[idx]  = true;
                    synthesizedCount++;

                    print("Synthesized chunk " + (idx+1) + "/" + total
                          + " — " + dur.toFixed(2) + "s");

                    // Once ALL chunks are synthesized, start playback
                    if (synthesizedCount === total) {
                        print("All chunks ready — starting gapless playback");
                        playFromBuffer(audioBuffer, 0, onAllDone);
                    }
                },
                function(err) {
                    print("Synthesis error chunk " + (idx+1) + ": " + err);
                    // Mark as synthesized with null so the count still reaches total
                    audioBuffer[idx]  = null;
                    synthesized[idx]  = true;
                    synthesizedCount++;
                    if (synthesizedCount === total) {
                        playFromBuffer(audioBuffer, 0, onAllDone);
                    }
                }
            );
        })(i);
    }
}

// Plays buffered audio tracks sequentially — no synthesis wait between them.
function playFromBuffer(buffer, index, onAllDone) {
    if (speakAbortFlag) {
        print("playFromBuffer: aborted at index " + index);
        isSpeakingActive = false;
        return;
    }

    if (index >= buffer.length) {
        print("Playback complete — all chunks played");
        isSpeakingActive = false;
        if (onAllDone) onAllDone();
        return;
    }

    var entry = buffer[index];

    // Skip null entries (synthesis failed for this chunk)
    if (!entry) {
        print("Skipping failed chunk " + (index+1));
        playFromBuffer(buffer, index + 1, onAllDone);
        return;
    }

    print("Playing chunk " + (index+1) + "/" + buffer.length
          + " — " + entry.duration.toFixed(2) + "s");

    try {
        script.audioOutput.audioTrack = entry.track;
        script.audioOutput.play(1);
    } catch(e) {
        print("Audio play error: " + e);
        playFromBuffer(buffer, index + 1, onAllDone);
        return;
    }

    // Gap reduction: trim up to 0.5s of tail silence between chunks.
    // Hard floor is 85% of the chunk's actual duration — a chunk can NEVER
    // be cut short regardless of how small the duration is.
    var gapTrim   = 0.3;
    var playDelay = Math.max(entry.duration * 0.85, entry.duration - gapTrim);
    scheduleDelay(playDelay, function() {
        if (speakAbortFlag) {
            print("playFromBuffer: aborted mid-chain at " + index);
            isSpeakingActive = false;
            return;
        }
        playFromBuffer(buffer, index + 1, onAllDone);
    });
}

// Call this to cleanly stop any in-progress playback
function stopSpeaking() {
    speakAbortFlag   = true;
    isSpeakingActive = false;
    try { if (script.audioOutput) script.audioOutput.stop(true); } catch(e) {}
}

// ═════════════════════════════════════════════════════════════════════════════
// SNAPPY IDLE ANTICS
// ═════════════════════════════════════════════════════════════════════════════

function snappyStartIdle() {
    if (!script.kittyObject) return;
    snappyIdleActive = true;
    var tr = script.kittyObject.getTransform();
    snappyBasePos   = tr.getLocalPosition();
    snappyBaseScale = tr.getLocalScale();
    snappyScheduleNextTrick();
}

function snappyStopIdle() {
    snappyIdleActive = false;
    if (snappyIdleHandle)  { snappyIdleHandle.cancel();         snappyIdleHandle  = null; }
    if (snappyIdleTimerEv) { snappyIdleTimerEv.enabled = false; snappyIdleTimerEv = null; }
    if (script.kittyObject) {
        var tr = script.kittyObject.getTransform();
        if (snappyBasePos)   tr.setLocalPosition(snappyBasePos);
        if (snappyBaseScale) tr.setLocalScale(snappyBaseScale);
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
    var tr = script.kittyObject.getTransform();
    snappyBasePos   = tr.getLocalPosition();
    snappyBaseScale = tr.getLocalScale();

    var roll = Math.random();
    if      (roll < 0.33) snappyDoCircle();
    else if (roll < 0.66) snappyDoSpin();
    else                  snappyDoJump();
}

function snappyDoCircle() {
    var base       = snappyBasePos;
    var radius     = randRange(3.0, 6.0);
    var dir        = Math.random() < 0.5 ? 1 : -1;
    var duration   = 2.2;
    var startAngle = Math.PI;
    var originalRot = script.kittyObject.getTransform().getLocalRotation();

    snappyIdleHandle = runAnim(duration,
        function(t) {
            if (!snappyIdleActive) return;
            var angle = startAngle + dir * easeInOut(t) * Math.PI * 2;
            var px = base.x + Math.cos(angle) * radius;
            var pz = base.z + Math.sin(angle) * radius;
            script.kittyObject.getTransform().setLocalPosition(new vec3(px, base.y, pz));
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

function snappyDoSpin() {
    var originalRot = script.kittyObject.getTransform().getLocalRotation();
    var spins    = Math.floor(randRange(3, 6));
    var dir      = Math.random() < 0.5 ? 1 : -1;
    var totalRad = dir * spins * Math.PI * 2;
    var duration = 0.5 + spins * 0.25;

    snappyIdleHandle = runAnim(duration,
        function(t) {
            if (!snappyIdleActive) return;
            script.kittyObject.getTransform().setLocalRotation(
                quat.fromEulerAngles(0, easeInOut(t) * totalRad, 0)
            );
        },
        function() {
            if (script.kittyObject)
                script.kittyObject.getTransform().setLocalRotation(originalRot);
            snappyIdleHandle = null;
            snappyScheduleNextTrick();
        }
    );
}

function snappyDoJump() {
    var base      = snappyBasePos;
    var baseScale = snappyBaseScale;
    var height    = randRange(6.0, 10.0);
    var duration  = 0.65;

    snappyIdleHandle = runAnim(duration,
        function(t) {
            if (!snappyIdleActive) return;
            var offsetY = t < 0.4
                ? easeOut(t / 0.4) * height
                : lerpVal(height, 0, easeOut((t - 0.4) / 0.6));
            script.kittyObject.getTransform().setLocalPosition(
                new vec3(base.x, base.y + offsetY, base.z)
            );
            if (t > 0.85) {
                var sq = Math.sin(((t - 0.85) / 0.15) * Math.PI);
                script.kittyObject.getTransform().setLocalScale(
                    new vec3(baseScale.x * (1 + sq * 0.18),
                             baseScale.y * (1 - sq * 0.15),
                             baseScale.z)
                );
            } else {
                script.kittyObject.getTransform().setLocalScale(baseScale);
            }
        },
        function() {
            if (script.kittyObject) {
                var tr = script.kittyObject.getTransform();
                tr.setLocalPosition(snappyBasePos);
                tr.setLocalScale(snappyBaseScale);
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
    print("State: SPEAKING — " + chunks.length + " chunk(s) | opening=" + !!isOpeningReport);

    if (script.kittyObject) script.kittyObject.enabled = true;
    setText(script.scanText, "");
    setText(script.statusText, "");

    snappyStartIdle();

    // All chunks synthesized in parallel, then played back gaplessly
    speakChunks(chunks, function() {
        if (isOpeningReport) {
            print("Opening report done — triggering badge");
            badgePopIn(function() { enterReadyState(); });
        } else {
            enterReadyState();
        }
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
    currentState          = STATE_RECORDING;
    isRecording           = true;
    latestTranscript      = "";
    finalTranscript       = "";
    accumulatedTranscript = "";   // clear full buffer for new recording session
    print("State: RECORDING");
    setText(script.statusText, "Listening...");

    try {
        var opts = AsrModule.AsrTranscriptionOptions.create();
        // Use a short silence termination so ASR auto-segments sentences naturally.
        // Each segment fires isFinal=true and gets appended to accumulatedTranscript.
        // We do NOT stop recording on isFinal — we keep going until pinch-up.
        opts.silenceUntilTerminationMs = 1200;
        opts.mode = AsrModule.AsrMode.HighAccuracy;

        opts.onTranscriptionUpdateEvent.add(function(e) {
            var incoming = e.text || "";

            if (e.isFinal) {
                // A complete sentence was recognized — append it to the full buffer
                if (incoming.trim() !== "") {
                    accumulatedTranscript = (accumulatedTranscript.trim() + " " + incoming.trim()).trim();
                    print("Sentence finalized: '" + incoming + "'");
                    print("Accumulated so far: '" + accumulatedTranscript + "'");
                }
                finalTranscript  = incoming;
                latestTranscript = "";   // clear interim now that sentence is done
            } else {
                // Interim update — show live progress but don't commit yet
                latestTranscript = incoming;
            }
        });

        opts.onTranscriptionErrorEvent.add(function(code) {
            print("ASR error: " + code);
            isRecording = false;
            if (currentState === STATE_RECORDING) enterReadyState();
        });

        asrModule.startTranscribing(opts);
        print("ASR started — hold pinch to keep recording, release to send");
    } catch(e) {
        print("ASR start error: " + e);
        isRecording = false;
        if (currentState === STATE_RECORDING) enterReadyState();
    }
}

function stopASRAndSend() {
    if (!isRecording) return;
    isRecording = false;

    // Stop ASR first so no more isFinal events fire after this point
    try {
        asrModule.stopTranscribing().catch(function(e) { print("ASR stop error: " + e); });
    } catch(e) { print("ASR stop exception: " + e); }

    // Build final text:
    // accumulatedTranscript holds all completed sentences.
    // latestTranscript holds any in-progress interim text at the moment of pinch-up.
    // We append the interim too so nothing is lost if the user releases mid-sentence.
    var pending = latestTranscript.trim();
    var full    = accumulatedTranscript.trim();
    if (pending !== "" && full.indexOf(pending) === -1) {
        full = (full + " " + pending).trim();
    }

    print("Final accumulated transcript: '" + full + "'");

    if (full !== "") {
        currentState = STATE_THINKING;
        setText(script.statusText, "Thinking...");
        sendToBackend(full);
    } else {
        print("Empty transcript — back to ready");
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