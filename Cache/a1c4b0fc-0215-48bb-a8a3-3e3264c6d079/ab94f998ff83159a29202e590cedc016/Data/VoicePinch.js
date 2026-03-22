//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev"
//@input SceneObject kittyObject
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

// ─── Variables ────────────────────────────────────────────────────────────────
var sessionId         = "session_" + Date.now();
var isWaitingForReply = false;
var isRecording       = false;
var latestTranscript  = "";
var finalTranscript   = "";
var reportLoaded      = false;

// ─── Init ─────────────────────────────────────────────────────────────────────
script.createEvent("OnStartEvent").bind(function() {
    print("App started. Session: " + sessionId);
    print("Inputs — audioOutput: " + script.audioOutput);
    print("Inputs — ttsAsset: " + script.ttsAsset);
    print("Inputs — kittyObject: " + script.kittyObject);

    if (script.kittyObject) {
        script.kittyObject.enabled = false;
    }

    try {
        var rightHand = SIK.HandInputData.getHand("right");
        if (rightHand) {
            rightHand.onPinchDown.add(onPinchDown);
            rightHand.onPinchUp.add(onPinchUp);
            print("Gestures ready");
        }
    } catch(e) {
        print("Hand init error: " + e);
    }

    currentState = STATE_IDLE;
    setText(script.scanText, "");
    setText(script.statusText, "Point at your report");
    print("State: IDLE — waiting for marker");

    // Find Image Tracking object and hook marker event
    try {
        var rootObjects = global.scene.getRootObjects();
        var imageTrackingObj = null;

        for (var i = 0; i < rootObjects.length; i++) {
            if (rootObjects[i].name === "Image Tracking") {
                imageTrackingObj = rootObjects[i];
                break;
            }
            // Check one level of children
            try {
                var children = rootObjects[i].getChildren();
                for (var j = 0; j < children.length; j++) {
                    if (children[j].name === "Image Tracking") {
                        imageTrackingObj = children[j];
                        break;
                    }
                }
            } catch(ce) {}
            if (imageTrackingObj) break;
        }

        if (imageTrackingObj) {
            print("Found Image Tracking object");
            var markerComp = imageTrackingObj.getComponent("MarkerTracking");
            if (markerComp) {
                markerComp.onMarkerFoundEvent.add(function() {
                    print("QR marker found!");
                    if (currentState === STATE_IDLE) {
                        currentState = STATE_LOADING;
                        setText(script.statusText, "Report found! Loading...");
                        loadReport(HARDCODED_REPORT);
                    }
                });
                markerComp.onMarkerLostEvent.add(function() {
                    print("QR marker lost");
                });
                print("Marker tracker ready");
            } else {
                print("MarkerTracking component not found — pinch to start");
                setText(script.statusText, "Pinch to start");
            }
        } else {
            print("Image Tracking object not found — pinch to start");
            setText(script.statusText, "Pinch to start");
        }
    } catch(e) {
        print("Marker setup error: " + e);
        setText(script.statusText, "Pinch to start");
    }
});

// ─── Gesture handlers ─────────────────────────────────────────────────────────
function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);

    if (currentState === STATE_IDLE) {
        // Fallback if marker tracking didn't wire up
        currentState = STATE_LOADING;
        setText(script.statusText, "Loading your report...");
        setText(script.scanText, "");
        loadReport(HARDCODED_REPORT);
    } else if (currentState === STATE_READY) {
        enterRecordingState();
    }
}

function onPinchUp() {
    print("Pinch UP — state: " + currentState);
    if (currentState === STATE_RECORDING) {
        stopASRAndSend();
    }
}

// ─── Load report ──────────────────────────────────────────────────────────────
function loadReport(qrData) {
    print("Calling /load-report...");

    var payload = JSON.stringify({
        sessionId: sessionId,
        reportData: qrData
    });

    script.internetModule.fetch(script.backendUrl + "/load-report", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        body: payload
    }).then(function(response) {
        print("load-report status: " + response.status);
        return response.text();
    }).then(function(responseText) {
        print("load-report response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.opening) {
                reportLoaded = true;
                enterSpeakingState(parsed.chunks || [parsed.opening]);
            } else {
                print("load-report failed: " + responseText);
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

// ─── Speaking state ───────────────────────────────────────────────────────────
function enterSpeakingState(chunks) {
    currentState = STATE_SPEAKING;
    print("State: SPEAKING — " + chunks.length + " chunks");

    if (script.kittyObject) script.kittyObject.enabled = true;
    setText(script.scanText, "");
    setText(script.statusText, "");

    speakChunks(chunks, 0, function() {
        enterReadyState();
    });
}

function speakChunks(chunks, index, onAllDone) {
    if (index >= chunks.length) {
        print("All chunks spoken");
        if (onAllDone) onAllDone();
        return;
    }

    var chunk = chunks[index];
    print("Speaking chunk " + (index + 1) + "/" + chunks.length + ": " + chunk);

    speakText(chunk, function() {
        retryAfterDelay(0.05, function() {
            speakChunks(chunks, index + 1, onAllDone);
        });
    });
}

// ─── Ready state ──────────────────────────────────────────────────────────────
function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY");
    setText(script.statusText, "Pinch to ask a question");
}

// ─── Recording state ──────────────────────────────────────────────────────────
function enterRecordingState() {
    currentState = STATE_RECORDING;
    isRecording = true;
    latestTranscript = "";
    finalTranscript = "";
    print("State: RECORDING");
    setText(script.statusText, "Listening...");

    try {
        var opts = AsrModule.AsrTranscriptionOptions.create();
        opts.silenceUntilTerminationMs = 500;
        opts.mode = AsrModule.AsrMode.HighAccuracy;

        opts.onTranscriptionUpdateEvent.add(function(e) {
            latestTranscript = e.text || "";
            if (e.isFinal) finalTranscript = e.text || "";
            print("ASR: " + latestTranscript + " isFinal=" + e.isFinal);
        });

        opts.onTranscriptionErrorEvent.add(function(code) {
            print("ASR error: " + code);
            isRecording = false;
            enterReadyState();
        });

        asrModule.startTranscribing(opts);
        print("ASR started");
    } catch(e) {
        print("ASR start error: " + e);
        isRecording = false;
        enterReadyState();
    }
}

function stopASRAndSend() {
    if (!isRecording) return;
    isRecording = false;

    var text = (finalTranscript || latestTranscript || "").trim();
    print("Transcript: " + text);

    asrModule.stopTranscribing().catch(function(e) {
        print("ASR stop error: " + e);
    });

    if (text !== "") {
        currentState = STATE_THINKING;
        setText(script.statusText, "Thinking...");
        sendToBackend(text);
    } else {
        print("Empty transcript — back to ready");
        enterReadyState();
    }
}

// ─── Backend voice call ───────────────────────────────────────────────────────
function sendToBackend(text) {
    if (isWaitingForReply) return;
    isWaitingForReply = true;
    print("Sending to backend: " + text);

    var payload = JSON.stringify({
        sessionId: sessionId,
        transcript: text
    });

    script.internetModule.fetch(script.backendUrl + "/voice-to-gpt", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        body: payload
    }).then(function(response) {
        return response.text();
    }).then(function(responseText) {
        print("voice-to-gpt response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.reply) {
                print("GPT reply: " + parsed.reply);
                enterSpeakingState(parsed.chunks || [parsed.reply]);
            } else {
                enterReadyState();
            }
        } catch(e) {
            print("voice-to-gpt parse error: " + e);
            enterReadyState();
        }
    }).catch(function(e) {
        print("voice-to-gpt network error: " + e);
        enterReadyState();
    }).finally(function() {
        isWaitingForReply = false;
    });
}

// ─── TTS ──────────────────────────────────────────────────────────────────────
function speakText(text, onComplete) {
    if (!script.ttsAsset) {
        print("ttsAsset not wired");
        if (onComplete) onComplete();
        return;
    }

    var cleaned = text.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    print("TTS: " + cleaned);

    var opts = TextToSpeech.Options.create();
    try { opts.voiceName = TextToSpeech.VoiceNames.Sasha; } catch(e) {}

    script.ttsAsset.synthesize(cleaned, opts,
        function(audioTrack) {
            print("TTS success");
            try {
                script.audioOutput.audioTrack = audioTrack;
                var wordCount = cleaned.split(" ").length;
                var duration = Math.max(1.2, wordCount * 0.32);
                script.audioOutput.play(1);
                print("Playing audio — " + duration + "s estimated");
                retryAfterDelay(duration, function() {
                    if (onComplete) onComplete();
                });
            } catch(e) {
                print("Play error: " + e);
                if (onComplete) onComplete();
            }
        },
        function(error, desc) {
            print("TTS error: " + error + " — " + desc);
            if (onComplete) onComplete();
        }
    );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function setText(component, value) {
    if (component) {
        try { component.text = value; } catch(e) {}
    }
}

function retryAfterDelay(seconds, callback) {
    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(seconds);
    ev.bind(function() { if (callback) callback(); });
}