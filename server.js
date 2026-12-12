const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Entrega a página web para o seu navegador
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Gerencia as conexões do ESP32 e dos ouvintes
wss.on('connection', (ws) => {
  console.log('Novo dispositivo conectado!');

  ws.on('message', (data, isBinary) => {
    // Repassa o áudio recebido do ESP32 para todos os navegadores conectados
    wss.clients.forEach((client) => {
      if (client !== ws && client.readyState === WebSocket.OPEN) {
        client.send(data, { binary: isBinary });
      }
    });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));
