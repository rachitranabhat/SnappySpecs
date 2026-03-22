//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev"
//@input SceneObject kittyObject
//@input Component.Text scanText
//@input Component.Text statusText
//@input Component.AudioComponent audioOutput
//@input Asset.TextToSpeechModule ttsAsset

var SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
var asrModule = require("LensStudio:AsrModule");
var cameraModule = require("LensStudio:CameraModule");

// ─── States ───────────────────────────────────────────────────────────────────
var STATE_SCANNING  = "scanning";
var STATE_LOADING   = "loading";
var STATE_SPEAKING  = "speaking";
var STATE_READY     = "ready";
var STATE_RECORDING = "recording";
var STATE_THINKING  = "thinking";
var currentState    = STATE_SCANNING;

// ─── Variables ────────────────────────────────────────────────────────────────
var sessionId         = "session_" + Date.now();
var isWaitingForReply = false;
var isRecording       = false;
var latestTranscript  = "";
var finalTranscript   = "";
var isCapturing       = false;
var scanInterval      = null;

// ─── Init ─────────────────────────────────────────────────────────────────────
script.createEvent("OnStartEvent").bind(function() {
    print("App started. Session: " + sessionId);

    if (script.kittyObject) script.kittyObject.enabled = false;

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

    enterScanningState();
});

// ─── Gesture handlers ─────────────────────────────────────────────────────────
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

// ─── Scanning state ───────────────────────────────────────────────────────────
function enterScanningState() {
    currentState = STATE_SCANNING;
    isCapturing = false;
    print("State: SCANNING");

    if (script.kittyObject) script.kittyObject.enabled = false;
    setText(script.scanText, "Point at your report QR code");
    setText(script.statusText, "Hold still for scanning...");

    // Start scanning loop — capture every 2 seconds
    startScanLoop();
}

function startScanLoop() {
    // Use UpdateEvent to repeatedly attempt capture
    var updateCount = 0;
    var scanEvent = script.createEvent("UpdateEvent");
    scanEvent.bind(function() {
        if (currentState !== STATE_SCANNING) {
            scanEvent.enabled = false;
            return;
        }

        updateCount++;
        // Attempt capture every ~120 frames (roughly every 2 seconds at 60fps)
        if (updateCount % 120 === 0 && !isCapturing) {
            captureAndDecodeQR();
        }
    });
}

function captureAndDecodeQR() {
    if (isCapturing) return;
    isCapturing = true;

    print("Capturing image for QR decode...");
    setText(script.statusText, "Scanning...");

    try {
        var imageRequest = cameraModule.createImageRequest();

        cameraModule.requestImage(imageRequest).then(function(imageFrame) {
            print("Image captured, encoding to base64...");

            Base64.encodeTextureAsync(
                imageFrame.texture,
                function(base64String) {
                    print("Base64 encoded, length: " + base64String.length);
                    sendImageForQRDecode(base64String);
                },
                function() {
                    print("Base64 encode failed");
                    isCapturing = false;
                    setText(script.statusText, "Hold still for scanning...");
                },
                CompressionQuality.LowQuality,
                EncodingType.Jpg
            );

        }).catch(function(e) {
            print("Image capture failed: " + e);
            isCapturing = false;
            setText(script.statusText, "Hold still for scanning...");
        });

    } catch(e) {
        print("Camera request error: " + e);
        isCapturing = false;
    }
}

function sendImageForQRDecode(base64Image) {
    print("Sending image to backend for QR decode...");

    var payload = JSON.stringify({
        imageBase64: base64Image
    });

    script.internetModule.fetch(script.backendUrl + "/decode-qr", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        body: payload
    }).then(function(response) {
        return response.text();
    }).then(function(responseText) {
        print("decode-qr response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.qrData) {
                print("QR decoded: " + parsed.qrData.substring(0, 80));
                currentState = STATE_LOADING;
                loadReport(parsed.qrData);
            } else {
                print("No QR found, retrying...");
                isCapturing = false;
                setText(script.statusText, "Hold still for scanning...");
            }
        } catch(e) {
            print("decode-qr parse error: " + e);
            isCapturing = false;
        }
    }).catch(function(e) {
        print("decode-qr network error: " + e);
        isCapturing = false;
    });
}

// ─── Load report ──────────────────────────────────────────────────────────────
function loadReport(qrData) {
    print("State: LOADING");
    setText(script.scanText, "");
    setText(script.statusText, "Loading your report...");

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
        return response.text();
    }).then(function(responseText) {
        print("load-report response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.opening) {
                enterSpeakingState(parsed.opening);
            } else {
                print("load-report failed");
                setText(script.statusText, "Error loading report, try again");
                retryAfterDelay(2.0, enterScanningState);
            }
        } catch(e) {
            print("load-report parse error: " + e);
        }
    }).catch(function(e) {
        print("load-report network error: " + e);
        setText(script.statusText, "Network error");
    });
}

// ─── Speaking state ───────────────────────────────────────────────────────────
function enterSpeakingState(text) {
    currentState = STATE_SPEAKING;
    print("State: SPEAKING");

    if (script.kittyObject) script.kittyObject.enabled = true;
    setText(script.scanText, "");
    setText(script.statusText, "");

    speakText(text, function() {
        enterReadyState();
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
            print("ASR: " + latestTranscript);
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

// ─── Backend voice call ───────────────────────────────────────────────────────
function sendToBackend(text) {
    if (isWaitingForReply) return;
    isWaitingForReply = true;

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
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.reply) {
                print("GPT reply: " + parsed.reply);
                enterSpeakingState(parsed.reply);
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
    print("Speaking: " + text);

    if (!script.ttsAsset) {
        print("ttsAsset not wired, skipping TTS");
        if (onComplete) onComplete();
        return;
    }

    var trimmed = text.length > 120 ? text.substring(0, 117) + "..." : text;
    var opts = TextToSpeech.Options.create();
    try { opts.voiceName = TextToSpeech.VoiceNames.Sasha; } catch(e) {}

    script.ttsAsset.synthesize(trimmed, opts,
        function(audioTrack) {
            print("TTS success, playing...");
            try {
                script.audioOutput.audioTrack = audioTrack;
                script.audioOutput.play(1);
                var wordCount = trimmed.split(" ").length;
                var duration = Math.max(2.0, wordCount * 0.45);
                retryAfterDelay(duration, function() {
                    if (onComplete) onComplete();
                });
            } catch(e) {
                print("Audio play error: " + e);
                if (onComplete) onComplete();
            }
        },
        function(error, desc) {
            print("TTS error: " + error + " " + desc);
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