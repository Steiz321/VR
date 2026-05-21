

function deg2rad(angle) {
    return angle * Math.PI / 180;
}

// Constructor
function Model(name) {
    this.name = name;
    this.iVertexBuffer = gl.createBuffer();
    this.iIndexBuffer = gl.createBuffer();
    this.count = 0;

    this.BufferData = function(vertices, indices) {

        gl.bindBuffer(gl.ARRAY_BUFFER, this.iVertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STREAM_DRAW);
        gl.vertexAttribPointer(shProgram.iAttribVertex, 3, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(shProgram.iAttribVertex);

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iIndexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STREAM_DRAW);

        this.count = indices.length;
    }

    this.Draw = function() {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.iVertexBuffer);
        gl.vertexAttribPointer(shProgram.iAttribVertex, 3, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(shProgram.iAttribVertex);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iIndexBuffer);
        gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }

    this.DrawWireframe = function() {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.iVertexBuffer);
        gl.vertexAttribPointer(shProgram.iAttribVertex, 3, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(shProgram.iAttribVertex);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iIndexBuffer);
        for (let p=0; p<this.count; p+=3)
            gl.drawElements(gl.LINE_LOOP, 3, gl.UNSIGNED_SHORT, p*2);
    }
}


function CreateSurfaceData(data, u_lines, v_lines) {
    u_lines = u_lines || 60;
    v_lines = v_lines || 60;

    const R0 = 1.0;
    const A  = 0.05;
    const k  = 15;
    const m  = 15;

    function corrugatedSphere(theta, phi) {
        let R = R0 + A * Math.sin(k * theta) * Math.cos(m * phi);
        return [
            R * Math.sin(theta) * Math.cos(phi),
            R * Math.sin(theta) * Math.sin(phi),
            R * Math.cos(theta)
        ];
    }

    let vertices = [];
    let indices  = [];

    for (let i = 0; i <= u_lines; i++) {
        let theta = (i * Math.PI) / u_lines;
        for (let j = 0; j <= v_lines; j++) {
            let phi = (j * 2 * Math.PI) / v_lines;
            vertices.push(...corrugatedSphere(theta, phi));
        }
    }

    for (let i = 0; i < u_lines; i++) {
        for (let j = 0; j < v_lines; j++) {
            let p1 = i * (v_lines + 1) + j;
            let p2 = p1 + 1;
            let p3 = (i + 1) * (v_lines + 1) + j;
            let p4 = p3 + 1;
            indices.push(p1, p2, p3);
            indices.push(p2, p4, p3);
        }
    }

    data.verticesF32 = new Float32Array(vertices);
    data.indicesU16  = new Uint16Array(indices);
}


// Plain UV sphere — used for the marker that visualizes the sound source.
function CreateSphereData(data, radius, segments) {
    radius   = radius   || 0.12;
    segments = segments || 24;

    let vertices = [];
    let indices  = [];

    for (let i = 0; i <= segments; i++) {
        let theta = (i * Math.PI) / segments;
        for (let j = 0; j <= segments; j++) {
            let phi = (j * 2 * Math.PI) / segments;
            vertices.push(
                radius * Math.sin(theta) * Math.cos(phi),
                radius * Math.sin(theta) * Math.sin(phi),
                radius * Math.cos(theta)
            );
        }
    }

    for (let i = 0; i < segments; i++) {
        for (let j = 0; j < segments; j++) {
            let p1 = i * (segments + 1) + j;
            let p2 = p1 + 1;
            let p3 = (i + 1) * (segments + 1) + j;
            let p4 = p3 + 1;
            indices.push(p1, p2, p3);
            indices.push(p2, p4, p3);
        }
    }

    data.verticesF32 = new Float32Array(vertices);
    data.indicesU16  = new Uint16Array(indices);
}