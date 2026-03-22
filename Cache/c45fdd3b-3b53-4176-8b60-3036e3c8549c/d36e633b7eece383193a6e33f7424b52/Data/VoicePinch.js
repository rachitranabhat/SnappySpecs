    //@input Asset.InternetModule internetModule
    //@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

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
    print("Speaking: " + text);

    try {
        var opts = TextToSpeech.Options.create();

        ttsModule.synthesize(text, opts, function(audio) {
            print("TTS success! audio type: " + typeof audio);
            print("audio value: " + audio);

            if (audio === null || audio === undefined) {
                print("Audio is null — may have played automatically");
                return;
            }

            // Try every possible play method
            var playMethods = ["play", "start", "resume", "playback", "output"];
            for (var i = 0; i < playMethods.length; i++) {
                if (typeof audio[playMethods[i]] === "function") {
                    print("Calling audio." + playMethods[i] + "()");
                    audio[playMethods[i]]();
                    return;
                }
            }

            // Log all properties on audio object
            print("audio type: " + typeof audio);
            try {
                var audioKeys = Object.keys(audio);
                print("audio keys: " + JSON.stringify(audioKeys));
            } catch(e) {
                print("audio keys error: " + e);
            }

            var audioCandidates = ["play","start","stop","duration","volume","data"];
            for (var j = 0; j < audioCandidates.length; j++) {
                print("audio." + audioCandidates[j] + " = " + typeof audio[audioCandidates[j]]);
            }

        }, function(err) {
            print("TTS error: " + err);
        });

        print("TTS synthesize called successfully");

    } catch(e) {
        print("speakReply error: " + e);
    }
}