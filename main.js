'use strict';

let gl;
let surface;                 // corrugated-sphere surface patch (stays still)
let marker;                  // small sphere visualizing the sound source
let shProgram;
let texShaderProgram;
let stereoCam;
let video;
let videoTexture;
let quadBuffer;
let videoReady = false;

let sensorSocket = null;
let accelData    = null;     // {x, y, z} when sensor connected

let audioEngine  = null;     // WebAudio spatial-audio graph (see AudioEngine.js)

// --- Sound-source orbit state (radians) ---
let srcAzimuth   = 0.6;      // angle around the vertical axis
let srcElevation = 0.2;      // angle above/below the horizontal plane
const ORBIT_RADIUS = 1.6;    // distance from the surface center

// Fixed display rotation — the surface no longer rotates; this just gives
// the scene a pleasant tilted viewing angle.
const DISPLAY_ROT = m4.axisRotation([0.707, 0.707, 0], 0.7);

// --- Mouse-drag control of the sound source (desktop fallback) ---
let dragging = false;
let lastMouseX = 0, lastMouseY = 0;
const DRAG_SPEED = 0.01;


function ShaderProgram(name, program) {
    this.name = name;
    this.prog = program;
    this.iAttribVertex              = -1;
    this.iColor                     = -1;
    this.iModelViewMatrix           = -1;
    this.iProjectionMatrix          = -1;

    this.Use = function() {
        gl.useProgram(this.prog);
    };
}


function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}


// Update the sound-source orbit angles. The phone (tangible interface) wins
// when connected; otherwise the angles come from mouse-drag handlers.
function updateSourceOrbit() {
    if (accelData) {
        const ax = accelData.x, ay = accelData.y, az = accelData.z;
        srcAzimuth   = Math.atan2(ax, ay);                              // roll  -> azimuth
        srcElevation = clamp(Math.atan2(az, ay), -Math.PI/3, Math.PI/3); // pitch -> elevation
    }
}


function draw() {
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // --- Webcam background at zero parallax ---
    if (videoReady) {
        drawWebcamBackground();
    }

    // --- Sound source position (orbits the surface center) ---
    updateSourceOrbit();

    let posRaw = [
        ORBIT_RADIUS * Math.sin(srcAzimuth) * Math.cos(srcElevation),
        ORBIT_RADIUS * Math.sin(srcElevation),
        ORBIT_RADIUS * Math.cos(srcAzimuth) * Math.cos(srcElevation),
    ];
    // Bring the orbit into the surface's display frame so what you see
    // (marker sphere) matches what you hear (WebAudio panner).
    let posWorld = m4.transformPoint(DISPLAY_ROT, posRaw);

    if (audioEngine) {
        audioEngine.setSourcePosition(posWorld[0], posWorld[1], posWorld[2]);
    }

    let surfaceModelView = DISPLAY_ROT;
    let markerModelView  = m4.translation(posWorld[0], posWorld[1], posWorld[2]);
    let translateToPointZero = m4.translation(0, 0, -10);

    shProgram.Use();

    // LEFT EYE (red channel)
    gl.uniformMatrix4fv(shProgram.iProjectionMatrix, false, stereoCam.calcLeftFrustum());
    let translateLeftEye = m4.translation(stereoCam.mEyeSeparation / 2, 0, 0);
    gl.colorMask(true, false, false, true);
    drawScene(surfaceModelView, markerModelView, translateLeftEye, translateToPointZero);

    // RIGHT EYE (cyan channel)
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(shProgram.iProjectionMatrix, false, stereoCam.calcRightFrustum());
    let translateRightEye = m4.translation(-stereoCam.mEyeSeparation / 2, 0, 0);
    gl.colorMask(false, true, true, true);
    drawScene(surfaceModelView, markerModelView, translateRightEye, translateToPointZero);

    gl.colorMask(true, true, true, true);
}


// Draws the still surface plus the orbiting sound-source marker for one eye.
function drawScene(surfaceModelView, markerModelView, translateEye, translateToPointZero) {
    let mv = m4.multiply(translateToPointZero, m4.multiply(translateEye, surfaceModelView));
    gl.uniformMatrix4fv(shProgram.iModelViewMatrix, false, mv);
    drawModelWithWireframe(surface, [0.6, 0.6, 0.6, 1]);

    mv = m4.multiply(translateToPointZero, m4.multiply(translateEye, markerModelView));
    gl.uniformMatrix4fv(shProgram.iModelViewMatrix, false, mv);
    drawModelWithWireframe(marker, [1.0, 0.45, 0.1, 1]);
}


function drawModelWithWireframe(model, fillColor) {
    // Filled polygons (slightly offset back so wireframe wins depth test)
    gl.uniform4fv(shProgram.iColor, fillColor);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    model.Draw();
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(0, 0);

    // Wireframe on top
    gl.uniform4fv(shProgram.iColor, [1, 1, 1, 1]);
    model.DrawWireframe();
}


function drawWebcamBackground() {
    gl.useProgram(texShaderProgram.prog);

    gl.bindTexture(gl.TEXTURE_2D, videoTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(texShaderProgram.iSampler, 0);

    gl.depthMask(false);

    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.vertexAttribPointer(texShaderProgram.iAttribPosition, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(texShaderProgram.iAttribPosition);
    gl.vertexAttribPointer(texShaderProgram.iAttribTexCoord, 2, gl.FLOAT, false, 16, 8);
    gl.enableVertexAttribArray(texShaderProgram.iAttribTexCoord);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.depthMask(true);
}


function updateCamera() {
    let eyeSep = parseFloat(document.getElementById('eyeSep').value);
    let fovDeg = parseFloat(document.getElementById('fov').value);
    let near   = parseFloat(document.getElementById('near').value);
    let conv   = parseFloat(document.getElementById('conv').value);

    document.getElementById('eyeSepVal').textContent = eyeSep.toFixed(2);
    document.getElementById('fovVal').textContent    = fovDeg.toFixed(0);
    document.getElementById('nearVal').textContent   = near.toFixed(1);
    document.getElementById('convVal').textContent   = conv.toFixed(1);

    stereoCam.mEyeSeparation        = eyeSep;
    stereoCam.eyeSeparation         = eyeSep;
    stereoCam.mFOV                  = fovDeg * Math.PI / 180;
    stereoCam.mNearClippingDistance = near;
    stereoCam.mConvergence          = conv;
}


// --- Audio UI handlers ---

function toggleAudio() {
    const btn = document.getElementById('playBtn');
    if (audioEngine.isPlaying()) {
        audioEngine.pause();
        btn.textContent = '▶ Play';
    } else {
        audioEngine.play();
        btn.textContent = '⏸ Pause';
    }
}


function updateFilter() {
    const enabled = document.getElementById('filterEnabled').checked;
    const freq    = parseFloat(document.getElementById('filterFreq').value);
    const q       = parseFloat(document.getElementById('filterQ').value);

    document.getElementById('filterFreqVal').textContent = freq.toFixed(0);
    document.getElementById('filterQVal').textContent    = q.toFixed(1);

    audioEngine.setFilterEnabled(enabled);
    audioEngine.setFilterFrequency(freq);
    audioEngine.setFilterQ(q);
}


// --- Sensor (tangible interface over WebSocket) ---

function setStatus(text, color) {
    const el = document.getElementById('sensorStatus');
    el.textContent = text;
    el.style.color = color;
}

function connectSensor() {
    if (sensorSocket) {
        sensorSocket.close();
        sensorSocket = null;
    }
    // Strip any accidental protocol prefix or port so the user can paste the full URL
    const ip = document.getElementById('sensorIp').value.trim()
        .replace(/^(wss?|https?):\/\//, '')
        .replace(/:.*$/, '');
    if (!ip) return;

    setStatus('Connecting…', 'orange');
    sensorSocket = new WebSocket('ws://' + ip + ':3000');
    sensorSocket.onmessage = e => { accelData = JSON.parse(e.data); };
    sensorSocket.onopen    = () => setStatus('Connected', 'green');
    sensorSocket.onclose   = () => { setStatus('Disconnected', 'red'); accelData = null; };
    sensorSocket.onerror   = () => setStatus('Error — check IP and bridge', 'red');
}


// --- Mouse-drag control of the sound source ---

function onMouseDown(e) {
    dragging = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
}

function onMouseMove(e) {
    if (!dragging || accelData) return;   // phone sensor overrides mouse
    srcAzimuth  += (e.clientX - lastMouseX) * DRAG_SPEED;
    srcElevation = clamp(srcElevation - (e.clientY - lastMouseY) * DRAG_SPEED,
                         -Math.PI/3, Math.PI/3);
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
}

function onMouseUp() {
    dragging = false;
}


function initGL() {
    // Main 3D shader
    let prog = createProgram(gl, vertexShaderSource, fragmentShaderSource);
    shProgram = new ShaderProgram('Basic', prog);
    shProgram.Use();
    shProgram.iAttribVertex     = gl.getAttribLocation(prog, 'vertex');
    shProgram.iModelViewMatrix  = gl.getUniformLocation(prog, 'ModelViewMatrix');
    shProgram.iProjectionMatrix = gl.getUniformLocation(prog, 'ProjectionMatrix');
    shProgram.iColor            = gl.getUniformLocation(prog, 'color');

    // Texture shader for webcam background
    let texProg = createProgram(gl, texVertexShaderSource, texFragmentShaderSource);
    texShaderProgram = new ShaderProgram('Texture', texProg);
    texShaderProgram.iAttribPosition = gl.getAttribLocation(texProg, 'aPosition');
    texShaderProgram.iAttribTexCoord = gl.getAttribLocation(texProg, 'aTexCoord');
    texShaderProgram.iSampler        = gl.getUniformLocation(texProg, 'uSampler');

    // Full-screen quad: [x, y, u, v] interleaved — u mirrored so webcam isn't flipped
    let quadVerts = new Float32Array([
        -1, -1,  1, 1,
         1, -1,  0, 1,
        -1,  1,  1, 0,
         1,  1,  0, 0,
    ]);
    quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);

    // Surface geometry (reused from PA#2)
    let data = {};
    CreateSurfaceData(data);
    surface = new Model('Surface');
    surface.BufferData(data.verticesF32, data.indicesU16);

    // Marker sphere — visualizes the orbiting sound source
    let sphereData = {};
    CreateSphereData(sphereData, 0.12, 24);
    marker = new Model('SoundSource');
    marker.BufferData(sphereData.verticesF32, sphereData.indicesU16);

    // Stereo camera defaults
    stereoCam = new StereoCamera(
        14.0,  // Convergence (dm)
        0.7,   // Eye Separation (dm)
        1.0,   // Aspect ratio (canvas is 600×600)
        0.4,   // FOV in radians (~23°)
        8.0,   // Near clipping (dm)
        20.0   // Far clipping (dm)
    );

    // Webcam texture — starts as 1×1 black placeholder
    videoTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, videoTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
                  new Uint8Array([0, 0, 0, 255]));

    gl.enable(gl.DEPTH_TEST);

    // Sync UI sliders to initial camera values
    document.getElementById('eyeSep').value         = stereoCam.mEyeSeparation;
    document.getElementById('fov').value            = Math.round(stereoCam.mFOV * 180 / Math.PI);
    document.getElementById('near').value           = stereoCam.mNearClippingDistance;
    document.getElementById('conv').value           = stereoCam.mConvergence;
    document.getElementById('eyeSepVal').textContent = stereoCam.mEyeSeparation.toFixed(2);
    document.getElementById('fovVal').textContent   = Math.round(stereoCam.mFOV * 180 / Math.PI);
    document.getElementById('nearVal').textContent  = stereoCam.mNearClippingDistance.toFixed(1);
    document.getElementById('convVal').textContent  = stereoCam.mConvergence.toFixed(1);
}


function initWebcam() {
    video = document.getElementById('webcam');
    navigator.mediaDevices.getUserMedia({ video: true })
        .then(stream => {
            video.srcObject = stream;
            video.addEventListener('playing', () => { videoReady = true; });
        })
        .catch(err => {
            console.warn('Webcam unavailable:', err);
        });
}


function initAudio() {
    const audioEl = document.getElementById('song');
    audioEngine = new AudioEngine(audioEl, ORBIT_RADIUS);

    document.getElementById('filterEnabled').addEventListener('change', updateFilter);
    document.getElementById('filterFreq').addEventListener('input', updateFilter);
    document.getElementById('filterQ').addEventListener('input', updateFilter);
}


function createProgram(gl, vShader, fShader) {
    let vsh = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vsh, vShader);
    gl.compileShader(vsh);
    if (!gl.getShaderParameter(vsh, gl.COMPILE_STATUS))
        throw new Error('Vertex shader error: ' + gl.getShaderInfoLog(vsh));

    let fsh = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fsh, fShader);
    gl.compileShader(fsh);
    if (!gl.getShaderParameter(fsh, gl.COMPILE_STATUS))
        throw new Error('Fragment shader error: ' + gl.getShaderInfoLog(fsh));

    let prog = gl.createProgram();
    gl.attachShader(prog, vsh);
    gl.attachShader(prog, fsh);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
        throw new Error('Link error: ' + gl.getProgramInfoLog(prog));
    return prog;
}


function init() {
    let canvas;
    try {
        canvas = document.getElementById('webglcanvas');
        gl = canvas.getContext('webgl');
        if (!gl) throw 'Browser does not support WebGL';
    } catch (e) {
        let holder = document.getElementById('canvas-holder');
        holder.textContent = 'Sorry, could not get a WebGL graphics context.';
        return;
    }
    try {
        initGL();
    } catch (e) {
        let holder = document.getElementById('canvas-holder');
        holder.textContent = 'Sorry, could not initialize WebGL: ' + e;
        return;
    }

    initWebcam();
    initAudio();

    // Drag on the canvas to move the sound source (desktop fallback for the phone).
    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    function renderLoop() {
        draw();
        requestAnimationFrame(renderLoop);
    }
    requestAnimationFrame(renderLoop);
}
