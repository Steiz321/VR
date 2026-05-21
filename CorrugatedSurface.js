"use strict";
//   R(theta, phi) = R0 + A * sin(k*theta) * cos(m*phi)
//   x = R * sin(theta) * cos(phi)
//   y = R * cos(theta)               <- Y is the up-axis in A-Frame/AR.js
//   z = R * sin(theta) * sin(phi)    <- PA#1's Z and Y are swapped so the
//                                       surface rests naturally on the marker

function buildCorrugatedSphereGeometry(uLines, vLines) {
  uLines = uLines || 64;
  vLines = vLines || 64;

  const R0 = 1.0; // base radius
  const A = 0.05; // corrugation amplitude
  const k = 15; // corrugations along theta
  const m = 15; // corrugations along phi

  function point(theta, phi) {
    const R = R0 + A * Math.sin(k * theta) * Math.cos(m * phi);
    return [
      R * Math.sin(theta) * Math.cos(phi),
      R * Math.cos(theta),
      R * Math.sin(theta) * Math.sin(phi),
    ];
  }

  const positions = [];
  const indices = [];

  for (let i = 0; i <= uLines; i++) {
    const theta = (i * Math.PI) / uLines;
    for (let j = 0; j <= vLines; j++) {
      const phi = (j * 2 * Math.PI) / vLines;
      positions.push(...point(theta, phi));
    }
  }

  for (let i = 0; i < uLines; i++) {
    for (let j = 0; j < vLines; j++) {
      const p1 = i * (vLines + 1) + j;
      const p2 = p1 + 1;
      const p3 = (i + 1) * (vLines + 1) + j;
      const p4 = p3 + 1;
      indices.push(p1, p2, p3);
      indices.push(p2, p4, p3);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Expose as an A-Frame geometry so the HTML can use:
AFRAME.registerGeometry("corrugated-sphere", {
  schema: {
    uLines: { type: "int", default: 64 },
    vLines: { type: "int", default: 64 },
  },
  init: function (data) {
    this.geometry = buildCorrugatedSphereGeometry(data.uLines, data.vLines);
  },
});
