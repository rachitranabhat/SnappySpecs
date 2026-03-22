    //@input Asset.InternetModule internetModule
    //@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"
    //@input Component.AudioComponent audioOutput

    const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
    const asrModule = require("LensStudio:AsrModule");
    const ttsModule = require("LensStudio:TextToSpeechModule");

    let isRecording = false;
    let latestTranscript = "";
    let finalTranscript = "";
    let sessionId = "session_" + Date.now();
    let isWaitingForReply = false;

    script.createEvent("OnStartEvent").bind(function () {
        try {
            var rightHand = SIK.HandInputData.getHand("right");
            print("Ready. Session: " + sessionId);
            bindHand("right", rightHand);
        } catch (e) {
            print("Init error: " + e);
        }
    });

    function bindHand(name, hand) {
        if (!hand) { print(name + " hand not found"); return; }
        hand.onPinchDown.add(function () {
            print("Pinch DOWN");
            startRecording();
        });
        hand.onPinchUp.add(function () {
            print("Pinch UP");
            stopRecordingAndSend();
        });
    }

    function startRecording() {
        if (isRecording) return;
        if (isWaitingForReply) { print("Waiting for reply, ignoring"); return; }
        isRecording = true;
        latestTranscript = "";
        finalTranscript = "";

        try {
            var options = AsrModule.AsrTranscriptionOptions.create();
            options.silenceUntilTerminationMs = 500;
            options.mode = AsrModule.AsrMode.HighAccuracy;

            options.onTranscriptionUpdateEvent.add(function (eventArgs) {
                latestTranscript = eventArgs.text || "";
                if (eventArgs.isFinal) {
                    finalTranscript = eventArgs.text || "";
                }
                print("ASR: " + latestTranscript + " (isFinal=" + eventArgs.isFinal + ")");
            });

            options.onTranscriptionErrorEvent.add(function (errorCode) {
                print("ASR error: " + errorCode);
                isRecording = false;
            });

            asrModule.startTranscribing(options);
            print("Recording started");
        } catch (e) {
            print("startRecording error: " + e);
            isRecording = false;
        }
    }

    function stopRecordingAndSend() {
        if (!isRecording) { print("Not recording, ignoring"); return; }
        isRecording = false;

        asrModule.stopTranscribing().then(function () {
            var text = (finalTranscript || latestTranscript || "").trim();
            print("Final transcript: " + text);
            if (text !== "") {
                sendToBackend(text);
            } else {
                print("Empty transcript, not sending");
            }
        }).catch(function (e) {
            print("Stop error: " + e);
            isWaitingForReply = false;
        });
    }

    function sendToBackend(text) {
        if (isWaitingForReply) { print("Already waiting, ignoring"); return; }
        isWaitingForReply = true;
        print("Sending: " + text);

        var payload = JSON.stringify({
            sessionId: sessionId,
            transcript: text
        });

        script.internetModule.fetch(script.backendUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json"
            },
            body: payload
        }).then(function (response) {
            print("Backend status: " + response.status);
            return response.text();
        }).then(function (responseText) {
            print("Backend response: " + responseText);
            try {
                var parsed = JSON.parse(responseText);
                if (parsed.ok && parsed.reply) {
                    print("GPT reply: " + parsed.reply);
                    print("Latency: " + parsed.latencyMs + "ms");
                    speakReply(parsed.reply);
                }
            } catch (e) {
                print("Parse error: " + e);
            }
        }).catch(function (e) {
            print("Network error: " + e);
        }).finally(function () {
            isWaitingForReply = false;
        });
    }

    function speakReply(text) {
        print("Probing TextToSpeech.Options...");

        try {
            var opts = TextToSpeech.Options.create();
            print("opts created: " + typeof opts);

            // Probe all properties on the options object
            var optCandidates = [
                "text", "voice", "language", "lang",
                "pitch", "rate", "speed", "volume",
                "onSuccess", "onComplete", "onError",
                "onSynthesisComplete", "callback"
            ];
            for (var i = 0; i < optCandidates.length; i++) {
                print("opts." + optCandidates[i] + " = " + typeof opts[optCandidates[i]]);
            }

            // Set text and try all 4-arg combinations
            opts.text = text;

            // Try: synthesize(opts, onSuccess, onError, extra)
            try {
                ttsModule.synthesize(opts, function(a) {
                    print("Success cb a: " + typeof a + " " + a);
                    if (a && typeof a.play === "function") a.play();
                }, function(e) {
                    print("Error cb: " + e);
                }, null);
                print("synthesize(opts, onSuccess, onError, null) called");
                return;
            } catch(e) { print("4-arg v1 failed: " + e); }

            // Try: synthesize(text, opts, onSuccess, onError)
            try {
                ttsModule.synthesize(text, opts, function(a) {
                    print("Success cb: " + typeof a);
                    if (a && typeof a.play === "function") a.play();
                }, function(e) {
                    print("Error cb: " + e);
                });
                print("synthesize(text, opts, onSuccess, onError) called");
                return;
            } catch(e) { print("4-arg v2 failed: " + e); }

            // Try: synthesize(opts, onSuccess, onError, onWord)
            try {
                ttsModule.synthesize(opts,
                    function(a) { print("complete: " + a); },
                    function(e) { print("error: " + e); },
                    function(w) { print("word: " + w); }
                );
                print("synthesize(opts, onComplete, onError, onWord) called");
                return;
            } catch(e) { print("4-arg v3 failed: " + e); }

        } catch(e) { print("Options.create failed: " + e); }
    }