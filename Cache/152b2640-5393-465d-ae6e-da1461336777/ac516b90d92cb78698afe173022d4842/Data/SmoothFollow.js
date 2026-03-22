// SmoothFollow.js
// Attach this script to your Snappy avatar object in Lens Studio
// Makes the avatar smoothly follow the camera's gaze and always face the user
// Designed for Spectacles — world-space billboard + follow behavior

// ============================================================
// INPUTS — Tweak these in the Inspector panel
// ============================================================

//@input Component.Camera camera
//@input float followSpeed = 3.0 {"hint":"How fast Snappy follows (1=slow drift, 5=responsive, 10=snappy)"}
//@input float distanceFromCamera = 60.0 {"hint":"How far in front of the camera (cm)"}
//@input float verticalOffset = -10.0 {"hint":"Vertical offset from eye level (negative = below)"}
//@input float horizontalOffset = 0.0 {"hint":"Horizontal offset (negative = left, positive = right)"}
//@input bool enableBillboard = true {"hint":"Always rotate to face the camera"}
//@input bool smoothRotation = true {"hint":"Smooth rotation vs instant snap"}
//@input float rotationSpeed = 5.0 {"hint":"How fast Snappy turns to face you"}

// ============================================================
// STATE
// ============================================================

var transform = script.getSceneObject().getTransform();
var cameraTransform;
var targetPosition;
var initialized = false;

// ============================================================
// INITIALIZATION
// ============================================================

function initialize() {
    if (!script.camera) {
        // Try to find the camera automatically
        var cameraObject = scene.getCameraType("perspective");
        if (!cameraObject) {
            print("SmoothFollow: ERROR — No camera assigned and none found in scene.");
            print("SmoothFollow: Please assign your Camera Object in the Inspector.");
            return;
        }
    }

    cameraTransform = script.camera.getSceneObject().getTransform();

    // Set initial position in front of the camera so Snappy
    // doesn't pop in from some random location
    var initialTarget = calculateTargetPosition();
    transform.setWorldPosition(initialTarget);

    initialized = true;
    print("SmoothFollow: Initialized — Snappy is following the camera.");
}

// ============================================================
// CALCULATE WHERE SNAPPY SHOULD BE
// ============================================================

function calculateTargetPosition() {
    var camPos = cameraTransform.getWorldPosition();
    var camForward = cameraTransform.forward;
    var camRight = cameraTransform.right;
    var camUp = cameraTransform.up;

    // Target = camera position + forward * distance + offsets
    var target = new vec3(
        camPos.x + camForward.x * script.distanceFromCamera
                 + camRight.x * script.horizontalOffset
                 + camUp.x * script.verticalOffset,

        camPos.y + camForward.y * script.distanceFromCamera
                 + camRight.y * script.horizontalOffset
                 + camUp.y * script.verticalOffset,

        camPos.z + camForward.z * script.distanceFromCamera
                 + camRight.z * script.horizontalOffset
                 + camUp.z * script.verticalOffset
    );

    return target;
}

// ============================================================
// SMOOTH LERP HELPER
// ============================================================

function lerpVec3(a, b, t) {
    t = Math.min(Math.max(t, 0), 1); // Clamp 0-1
    return new vec3(
        a.x + (b.x - a.x) * t,
        a.y + (b.y - a.y) * t,
        a.z + (b.z - a.z) * t
    );
}

// ============================================================
// BILLBOARD — MAKE SNAPPY FACE THE CAMERA
// ============================================================

function applyBillboard() {
    if (!script.enableBillboard) return;

    var snappyPos = transform.getWorldPosition();
    var camPos = cameraTransform.getWorldPosition();

    // Direction from Snappy to camera
    var lookDir = new vec3(
        camPos.x - snappyPos.x,
        0, // Keep Y-axis upright — no tilting
        camPos.z - snappyPos.z
    );

    // Don't rotate if too close (avoids jitter)
    if (lookDir.length < 0.01) return;

    lookDir = lookDir.normalize();

    // Calculate target rotation
    var targetRotation = quat.lookAt(lookDir, vec3.up());

    if (script.smoothRotation) {
        // Smooth slerp rotation
        var currentRotation = transform.getWorldRotation();
        var t = Math.min(script.rotationSpeed * getDeltaTime(), 1);
        var smoothedRotation = quat.slerp(currentRotation, targetRotation, t);
        transform.setWorldRotation(smoothedRotation);
    } else {
        // Instant snap
        transform.setWorldRotation(targetRotation);
    }
}

// ============================================================
// UPDATE LOOP — RUNS EVERY FRAME
// ============================================================

function onUpdate() {
    if (!initialized) return;

    var dt = getDeltaTime();

    // 1. Calculate where Snappy should be
    var target = calculateTargetPosition();

    // 2. Smoothly move toward that position
    var currentPos = transform.getWorldPosition();
    var lerpFactor = Math.min(script.followSpeed * dt, 1);
    var newPos = lerpVec3(currentPos, target, lerpFactor);
    transform.setWorldPosition(newPos);

    // 3. Face the camera
    applyBillboard();
}

// ============================================================
// BIND EVENTS
// ============================================================

var updateEvent = script.createEvent("UpdateEvent");
updateEvent.bind(onUpdate);

// Initialize on first frame
var turnOnEvent = script.createEvent("TurnOnEvent");
turnOnEvent.bind(function() {
    initialize();
});