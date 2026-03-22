const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;

script.createEvent("OnStartEvent").bind(function () {
    try {
        let leftHand = SIK.HandInputData.getHand("left");
        let rightHand = SIK.HandInputData.getHand("right");

        print("Voice pinch controller ready");

        bindHand("LEFT", leftHand);
        bindHand("RIGHT", rightHand);

    } catch (e) {
        print("Init error: " + e);
    }
});

function bindHand(name, hand) {
    if (!hand) {
        print(name + " hand not found");
        return;
    }

    print(name + " hand object found");

    hand.onPinchDown.add(function () {
        print(name + " PINCH DOWN");
    });

    hand.onPinchUp.add(function () {
        print(name + " PINCH UP");
    });
}