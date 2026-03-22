const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;

let rightHand = null;
let isPinching = false;

script.createEvent("OnStartEvent").bind(function () {
    try {
        rightHand = SIK.HandInputData.getHand("right");

        if (!rightHand) {
            print("Right hand not found");
            return;
        }

        rightHand.onPinchDown.add(function () {
            isPinching = true;
            print("PINCH DOWN");
        });

        rightHand.onPinchUp.add(function () {
            isPinching = false;
            print("PINCH UP");
        });

        print("Pinch test initialized");
    } catch (e) {
        print("Init error: " + e);
    }
});