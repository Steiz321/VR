'use strict';

const http = require('http');
const os   = require('os');
const fs   = require('fs');
const path = require('path');
const WebSocket = require('ws');

let latestAccel = { x: 0, y: 0, z: 9.81 };

const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    if (req.method === 'GET' && req.url === '/phone.html') {
        fs.readFile(path.join(__dirname, 'phone.html'), (err, data) => {
            if (err) { res.writeHead(404); res.end('Not found'); return; }
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end(data);
        });
        return;
    }

    if (req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            try {
                const json = JSON.parse(body);
                // Sensor Logger format: { messageBody: [{ sensor, time, values: {x,y,z} }] }
                if (Array.isArray(json.messageBody)) {
                    for (const entry of json.messageBody) {
                        const name = (entry.sensor || '').toLowerCase();
                        if (name.includes('accelero') && entry.values) {
                            latestAccel = {
                                x: entry.values.x || 0,
                                y: entry.values.y || 0,
                                z: entry.values.z || 0
                            };
                        }
                    }
                // Flat format: { x, y, z }
                } else if (json.x !== undefined) {
                    latestAccel = { x: json.x, y: json.y, z: json.z };
                }
            } catch (e) {
                // ignore malformed JSON
            }
            res.writeHead(200, { 'Content-Type': 'text/plain' });
            res.end('OK');
        });
        return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Sensor bridge running');
});

const wss = new WebSocket.Server({ server });

wss.on('connection', (ws, req) => {
    console.log('Client connected from', req.socket.remoteAddress);

    ws.on('message', (raw) => {
        try {
            const json = JSON.parse(raw);
            // Phone sends {x,y,z,type:'phone'} — update and broadcast to browser clients
            if (json.type === 'phone') {
                latestAccel = { x: json.x || 0, y: json.y || 0, z: json.z || 0 };
                for (const client of wss.clients) {
                    if (client !== ws && client.readyState === WebSocket.OPEN) {
                        client.send(JSON.stringify(latestAccel));
                    }
                }
            }
        } catch (e) { /* ignore */ }
    });

    ws.on('close', () => console.log('Client disconnected'));
});

// Also broadcast via interval for clients that rely on polling
setInterval(() => {
    const msg = JSON.stringify(latestAccel);
    for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) {
            client.send(msg);
        }
    }
}, 20);

const PORT = 3000;
server.listen(PORT, '0.0.0.0', () => {
    // Find local IPv4 address to print helpful URLs
    let localIp = 'YOUR_PC_IP';
    const ifaces = os.networkInterfaces();
    for (const iface of Object.values(ifaces)) {
        for (const addr of iface) {
            if (addr.family === 'IPv4' && !addr.internal) {
                localIp = addr.address;
                break;
            }
        }
        if (localIp !== 'YOUR_PC_IP') break;
    }

    console.log('=== Sensor Bridge ===');
    console.log(`Sensor Logger POST URL : http://${localIp}:${PORT}/data`);
    console.log(`WebGL WebSocket URL    : ws://${localIp}:${PORT}`);
    console.log('====================');
});
