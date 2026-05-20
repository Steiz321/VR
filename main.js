'use strict';

let gl;
let surface;
let shProgram;
let texShaderProgram;
let spaceball;
let stereoCam;
let video;
let videoTexture;
let quadBuffer;
let videoReady = false;

let sensorSocket = null;
let accelData    = null;   // {x, y, z} when sensor connected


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


// Returns a 4x4 rotation matrix that tilts the model to match phone tilt.
// Accelerometer reading [ax,ay,az] = reaction to gravity = device "up" direction.
// Maps world Y-axis [0,1,0] onto that vector (pitch+roll only, no yaw).
function getRotationFromAccelerometer(ax, ay, az) {
    let u = m4.normalize([ax, ay, az]);
    let axis = m4.cross([0, 1, 0], u);
    let sinAngle = Math.sqrt(axis[0]*axis[0] + axis[1]*axis[1] + axis[2]*axis[2]);
    let cosAngle = m4.dot([0, 1, 0], u);  // = u[1]

    if (sinAngle < 0.001) {
        return cosAngle > 0 ? m4.identity() : m4.axisRotation([1, 0, 0], Math.PI);
    }
    return m4.axisRotation(m4.normalize(axis), Math.atan2(sinAngle, cosAngle));
}


function draw() {
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // --- Webcam background at zero parallax ---
    if (videoReady) {
        drawWebcamBackground();
    }

    // --- Model view: sensor when connected, trackball otherwise ---
    let modelView = accelData
        ? getRotationFromAccelerometer(accelData.x, accelData.y, accelData.z)
        : m4.multiply(m4.axisRotation([0.707, 0.707, 0], 0.7), spaceball.getViewMatrix());

    let translateToPointZero = m4.translation(0, 0, -10);

    shProgram.Use();

    // LEFT EYE (red channel)
    let matrLeftFrustum = stereoCam.calcLeftFrustum();
    gl.uniformMatrix4fv(shProgram.iProjectionMatrix, false, matrLeftFrustum);

    let translateLeftEye = m4.translation(stereoCam.mEyeSeparation / 2, 0, 0);
    let matAccum1 = m4.multiply(translateLeftEye, modelView);
    let matAccum2 = m4.multiply(translateToPointZero, matAccum1);
    gl.uniformMatrix4fv(shProgram.iModelViewMatrix, false, matAccum2);

    gl.colorMask(true, false, false, true);
    drawSurfaceWithWireframe();

    // RIGHT EYE (cyan channel)
    gl.clear(gl.DEPTH_BUFFER_BIT);

    let matrRightFrustum = stereoCam.calcRightFrustum();
    gl.uniformMatrix4fv(shProgram.iProjectionMatrix, false, matrRightFrustum);

    let translateRightEye = m4.translation(-stereoCam.mEyeSeparation / 2, 0, 0);
    matAccum1 = m4.multiply(translateRightEye, modelView);
    matAccum2 = m4.multiply(translateToPointZero, matAccum1);
    gl.uniformMatrix4fv(shProgram.iModelViewMatrix, false, matAccum2);

    gl.colorMask(false, true, true, true);
    drawSurfaceWithWireframe();

    gl.colorMask(true, true, true, true);
}


function drawSurfaceWithWireframe() {
    // Filled polygons (slightly offset back so wireframe wins depth test)
    gl.uniform4fv(shProgram.iColor, [0.6, 0.6, 0.6, 1]);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    surface.Draw();
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(0, 0);

    // Wireframe on top
    gl.uniform4fv(shProgram.iColor, [1, 1, 1, 1]);
    surface.DrawWireframe();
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

    draw();
}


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

    // Surface geometry
    let data = {};
    CreateSurfaceData(data);
    surface = new Model('Surface');
    surface.BufferData(data.verticesF32, data.indicesU16);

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
    spaceball = new TrackballRotator(canvas, draw, 0);

    function renderLoop() {
        draw();
        requestAnimationFrame(renderLoop);
    }
    requestAnimationFrame(renderLoop);
}
