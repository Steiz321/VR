'use strict';

// WebAudio graph for PA#3 spatial audio.
//
// Signal chain:
//   <audio> --> MediaElementSource --> [notch BiquadFilter] --> Panner --> destination
//
// The notch filter is bypassed when the checkbox is off (source connects
// straight to the panner). The listener stays fixed at the surface center,
// so the orbiting source audibly circles the listener's head.
function AudioEngine(audioElement, orbitRadius) {
    this.audioEl       = audioElement;
    this.ctx           = null;
    this.source        = null;
    this.notch         = null;
    this.panner        = null;
    this.filterEnabled = false;
    this.filterFreq    = 1000;   // Hz  — notch center frequency
    this.filterQ       = 1;      //      notch sharpness
    this.ready         = false;

    // Build the graph on first use — AudioContext must be created from a
    // user gesture (browser autoplay policy).
    this.init = function() {
        if (this.ready) return;

        const Ctx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new Ctx();

        this.source = this.ctx.createMediaElementSource(this.audioEl);

        // Notch (band-reject) filter — assignment variant "Режекторний фільтр".
        this.notch = this.ctx.createBiquadFilter();
        this.notch.type            = 'notch';            // band-reject filter
        this.notch.frequency.value = this.filterFreq;    // center of the rejected band
        this.notch.Q.value         = this.filterQ;       // higher Q = narrower notch

        // Spatial panner — the orbiting sound source.
        this.panner = this.ctx.createPanner();
        this.panner.panningModel  = 'HRTF';
        this.panner.distanceModel = 'inverse';
        this.panner.refDistance   = orbitRadius;  // unity gain at orbit radius
        this.panner.maxDistance   = 100;
        this.panner.rolloffFactor = 1;

        // Listener fixed at the geometric center, facing -Z (same as camera).
        const l = this.ctx.listener;
        if (l.positionX) {
            l.positionX.value = 0; l.positionY.value = 0; l.positionZ.value = 0;
            l.forwardX.value  = 0; l.forwardY.value  = 0; l.forwardZ.value  = -1;
            l.upX.value       = 0; l.upY.value       = 1; l.upZ.value       = 0;
        } else {
            l.setPosition(0, 0, 0);
            l.setOrientation(0, 0, -1, 0, 1, 0);
        }

        this.panner.connect(this.ctx.destination);
        this.rebuildChain();
        this.ready = true;
    };

    // Wire source -> [notch] -> panner depending on the filter checkbox.
    this.rebuildChain = function() {
        this.source.disconnect();
        this.notch.disconnect();
        if (this.filterEnabled) {
            this.source.connect(this.notch);
            this.notch.connect(this.panner);
        } else {
            this.source.connect(this.panner);
        }
    };

    this.play = function() {
        this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        this.audioEl.play();
    };

    this.pause = function() {
        this.audioEl.pause();
    };

    this.isPlaying = function() {
        return !this.audioEl.paused;
    };

    // Move the sound source. The visual marker sphere uses the same vector.
    this.setSourcePosition = function(x, y, z) {
        if (!this.ready) return;
        if (this.panner.positionX) {
            this.panner.positionX.value = x;
            this.panner.positionY.value = y;
            this.panner.positionZ.value = z;
        } else {
            this.panner.setPosition(x, y, z);
        }
    };

    this.setFilterEnabled = function(enabled) {
        this.filterEnabled = enabled;
        if (this.ready) this.rebuildChain();
    };

    this.setFilterFrequency = function(hz) {
        this.filterFreq = hz;
        if (this.ready) this.notch.frequency.value = hz;
    };

    this.setFilterQ = function(q) {
        this.filterQ = q;
        if (this.ready) this.notch.Q.value = q;
    };
}
