// Nexo para Windows (Controlo): abre a versão online numa janela própria,
// fica junto ao relógio quando a janela é fechada e mostra os avisos do Windows.
const { app, BrowserWindow, Tray, Menu, shell, nativeImage, ipcMain } = require('electron');
const path = require('path');
const ENDERECO = 'https://nexo-app-production-12c22c2d.up.railway.app/';
let janela, bandeja, aSair = false, avisado = false;

if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('pt.nexo.controlo');

function mostrar() { if (!janela) return; if (janela.isMinimized()) janela.restore(); janela.show(); janela.focus(); }
app.on('second-instance', mostrar);
ipcMain.on('mostrar', mostrar);

app.whenReady().then(() => {
  const icone = nativeImage.createFromPath(path.join(__dirname, 'icon.png'));
  janela = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600, icon: icone, autoHideMenuBar: true, backgroundColor: '#F3F7F9',
    webPreferences: { contextIsolation: true, backgroundThrottling: false, preload: path.join(__dirname, 'preload.js') },
  });
  janela.loadURL(ENDERECO);
  // Sem ligação no arranque: página simples com nova tentativa, em vez de uma janela em branco.
  janela.webContents.on('did-fail-load', (e, codigo, descricao, url, principal) => {
    if (!principal) return;
    janela.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      '<body style="font:16px system-ui;background:#F3F7F9;color:#10282E;padding:48px"><h1>Sem ligação</h1><p>O Nexo não conseguiu ligar ao servidor. Verifica a internet e tenta de novo.</p>' +
      '<p><a href="' + ENDERECO + '" style="display:inline-block;background:#007D78;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">Tentar de novo</a></p></body>'));
  });
  // Ligações externas (por exemplo, mapas) abrem no browser do Windows.
  janela.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  // Fechar a janela não termina o Nexo: continua junto ao relógio para os avisos chegarem.
  janela.on('close', (e) => {
    if (aSair) return;
    e.preventDefault(); janela.hide();
    if (!avisado) { avisado = true; bandeja.displayBalloon({ title: 'O Nexo continua ativo', content: 'Os avisos continuam a chegar. Para terminar, usa «Sair» no ícone junto ao relógio.' }); }
  });

  bandeja = new Tray(icone.resize({ width: 16, height: 16 }));
  bandeja.setToolTip('Nexo · Notas de serviço');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Abrir o Nexo', click: mostrar },
    { label: 'Iniciar com o Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (i) => { app.setLoginItemSettings({ openAtLogin: i.checked }); bandeja.setContextMenu(menu()); } },
    { type: 'separator' },
    { label: 'Sair', click: () => { aSair = true; app.quit(); } },
  ]);
  bandeja.setContextMenu(menu());
  bandeja.on('click', mostrar);
});
app.on('window-all-closed', () => {});
