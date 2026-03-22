if (script.onAwake) {
    script.onAwake();
    return;
}
function checkUndefined(property, showIfData) {
    for (var i = 0; i < showIfData.length; i++) {
        if (showIfData[i][0] && script[showIfData[i][0]] != showIfData[i][1]) {
            return;
        }
    }
    if (script[property] == undefined) {
        throw new Error("Input " + property + " was not provided for the object " + script.getSceneObject().name);
    }
}
// @input SceneObject badgeObject
// @input SceneObject raysObject
// @input SceneObject ringObject
// @input bool playOnStart = true
// @input float spinDegrees = 540
// @input float badgeDuration = 0.75
// @input float rayDuration = 0.7
// @input float ringDuration = 0.5
if (!global.BaseScriptComponent) {
    function BaseScriptComponent() {}
    global.BaseScriptComponent = BaseScriptComponent;
    global.BaseScriptComponent.prototype = Object.getPrototypeOf(script);
    global.BaseScriptComponent.prototype.__initialize = function () {};
    global.BaseScriptComponent.getTypeName = function () {
        throw new Error("Cannot get type name from the class, not decorated with @component");
    };
}
var Module = require("../../../Modules/Src/Assets/Badge Animation");
Object.setPrototypeOf(script, Module.BadgeEarnedAnimation.prototype);
script.__initialize();
let awakeEvent = script.createEvent("OnAwakeEvent");
awakeEvent.bind(() => {
    checkUndefined("badgeObject", []);
    checkUndefined("raysObject", []);
    checkUndefined("ringObject", []);
    checkUndefined("playOnStart", []);
    checkUndefined("spinDegrees", []);
    checkUndefined("badgeDuration", []);
    checkUndefined("rayDuration", []);
    checkUndefined("ringDuration", []);
    if (script.onAwake) {
       script.onAwake();
    }
});
