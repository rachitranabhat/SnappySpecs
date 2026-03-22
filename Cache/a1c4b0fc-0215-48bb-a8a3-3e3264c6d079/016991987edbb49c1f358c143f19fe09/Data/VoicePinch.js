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

var STATE_LOADING   = "loading";
var STATE_SPEAKING  = "speaking";
var STATE_READY     = "ready";
var STATE_RECORDING = "recording";
var STATE_THINKING  = "thinking";
var currentState    = STATE_LOADING;

var sessionId         = "session_" + Date.now();
var isWaitingForReply = false;
var isRecording       = false;
var latestTranscript  = "";
var finalTranscript   = "";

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

    // ── ML / Camera capability test ──
    try {
        var mlKit = require("LensStudio:MLKit");
        print("MLKit available: " + JSON.stringify(Object.keys(mlKit)));
    } catch(e) {
        print("MLKit not available: " + e);
    }

    try {
    var camModule = require("LensStudio:CameraModule");
    print("CameraModule exists: true");
    
    // Try to get the device camera
    var camDevice = camModule.CameraDevice;
    print("CameraDevice: " + camDevice);
    
    var request = camModule.createCameraRequest();
    print("createCameraRequest: " + request);
    
} catch(e) {
    print("CameraModule probe error: " + e);
}

    // ── Temp: load hardcoded report until QR scanning is implemented ──
    print("Loading hardcoded report...");
    setText(script.scanText, "");
    setText(script.statusText, "Loading your report...");
    loadReport(HARDCODED_REPORT);
});

function onPinchDown() {
    print("Pinch DOWN — state: " + currentState);
    if (currentState === STATE_READY) {
        enterRecordingState();
    }
}

function onPinchUp() {
    print("Pinch UP — state: " + currentState);
    if (currentState === STATE_RECORDING) {
        stopASRAndSend();
    }
}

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
                print("Opening: " + parsed.opening);
                enterSpeakingState(parsed.chunks || [parsed.opening]);
            } else {
                print("load-report failed: " + responseText);
                setText(script.statusText, "Error loading report");
            }
        } catch(e) {
            print("load-report parse error: " + e);
        }
    }).catch(function(e) {
        print("load-report network error: " + e);
        setText(script.statusText, "Network error");
    });
}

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

    // Pre-synthesize next chunk while current one plays
    var nextAudioTrack = null;
    if (index + 1 < chunks.length) {
        var nextCleaned = chunks[index + 1].replace(/\n/g, " ").replace(/\s+/g, " ").trim();
        var nextOpts = TextToSpeech.Options.create();
        try { nextOpts.voiceName = TextToSpeech.VoiceNames.Sasha; } catch(e) {}
        script.ttsAsset.synthesize(nextCleaned, nextOpts,
            function(track) { nextAudioTrack = track; },
            function(err) { print("Pre-synth error: " + err); }
        );
    }

    speakText(chunk, function() {
        retryAfterDelay(0.05, function() {
            speakChunks(chunks, index + 1, onAllDone);
        });
    });
}

function enterReadyState() {
    currentState = STATE_READY;
    print("State: READY");
    setText(script.statusText, "Pinch to ask a question");
}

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
        print("Empty transcript");
        enterReadyState();
    }
}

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

function speakText(text, onComplete, preloadedTrack) {
    if (!script.ttsAsset) {
        print("ttsAsset not wired");
        if (onComplete) onComplete();
        return;
    }

    var cleaned = text.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    print("TTS: " + cleaned);

    var opts = TextToSpeech.Options.create();
    try { opts.voiceName = TextToSpeech.VoiceNames.Sasha; } catch(e) {}

    function playTrack(audioTrack) {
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
    }

    if (preloadedTrack) {
        playTrack(preloadedTrack);
    } else {
        script.ttsAsset.synthesize(cleaned, opts, playTrack,
            function(error, desc) {
                print("TTS error: " + error + " — " + desc);
                if (onComplete) onComplete();
            }
        );
    }
}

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