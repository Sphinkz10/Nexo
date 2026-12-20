import random
from playwright.sync_api import sync_playwright
U='http://localhost:3939/'; R=str(random.randint(1000,9999)); errs=[]; LONGO='Associação Humanitária dos Bombeiros Voluntários de Vila Nova de Cerveira e Arredores'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); cx=b.new_context(viewport={'width':1400,'height':900}); pg=cx.new_page()
    pg.on('pageerror',lambda e:errs.append(str(e)))
    def sem_scroll(nome):
        w=pg.evaluate("[document.documentElement.scrollWidth,innerWidth]"); assert w[0]<=w[1]+1, (nome,w)
    pg.goto(U+'#/registar'); pg.fill('#f_org','Assistência Minho'); pg.fill('#f_nome','Sofia Lima'); pg.fill('#f_email',f'a{R}@ex.pt'); pg.fill('#f_pass','segredo123'); pg.click('button.p'); pg.wait_for_selector('text=Quadro de serviços')
    pg.goto(U+'#/clientes'); pg.click('text=+ Novo cliente'); pg.fill('.dlg #f_nome',LONGO); pg.fill('.dlg #f_morada','Avenida Doutor Francisco Sá Carneiro, Edifício Comercial Norte, Bloco B, 3.º Esquerdo'); pg.fill('.dlg #f_localidade','Vila Nova de Cerveira'); pg.click('.dlg button.p'); pg.wait_for_selector('h2:has-text("Bombeiros")')
    pg.goto(U+'#/equips'); pg.click('text=+ Novo equipamento'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200); assert pg.locator('.dlg').count()==0, 'Escape não fecha'
    pg.click('text=+ Novo equipamento'); pg.fill('.dlg #f_marca','Konica Minolta'); pg.fill('.dlg #f_modelo','bizhub C250i Multifunções'); pg.fill('.dlg #f_serie','0012345678901234567890'); pg.select_option('.dlg #f_local',label=pg.locator('.dlg #f_local option', has_text='Bombeiros').inner_text()); pg.click('.dlg button.p'); pg.wait_for_selector('td:has-text("0012345678901234567890")')
    pg.click('text=+ Nova nota'); pg.wait_for_selector('#f_equip'); pg.select_option('#f_equip',label=pg.locator('#f_equip option', has_text='0012345').inner_text()); pg.fill('#f_pedido','A máquina apresenta uma mensagem de erro intermitente no painel sempre que se tenta digitalizar para pasta partilhada.'); pg.select_option('#f_tec',label='Sofia Lima'); pg.fill('#f_ini',pg.evaluate("agora().slice(0,10)")+'T23:00'); pg.select_option('#f_prio','urgente'); pg.click('button.p[type=submit]'); pg.wait_for_selector('text=Marcações')
    nid=pg.evaluate("location.hash.split('/')[2]")
    for w in (1180,900):
        pg.set_viewport_size({'width':w,'height':800})
        for r in ['quadro','agenda','lista','clientes','equipa','equips','avisos','org','stock','analise','nota/'+nid,'doc/'+nid,'nova']:
            pg.goto(U+'#/'+r); pg.wait_for_timeout(250); sem_scroll(f'controlo {w} {r}')
    # teclado no quadro
    pg.set_viewport_size({'width':1400,'height':900}); pg.goto(U+'#/quadro'); pg.wait_for_selector('.card.clk'); [pg.keyboard.press('Tab') for _ in range(60) if not pg.evaluate("document.activeElement.classList.contains('card')")]; foco=pg.evaluate("getComputedStyle(document.activeElement).outlineStyle"); assert pg.evaluate("document.activeElement.classList.contains('card')"),'cartão não alcançável por teclado'; pg.keyboard.press('Enter'); pg.wait_for_selector('h1:has-text("NS 1048")'); assert foco!='none','foco invisível'
    pg.evaluate("localStorage.nxModo='t'")
    for w in (320,360,430):
        pg.set_viewport_size({'width':w,'height':740}); pg.goto(U+'#/'); pg.reload(); pg.wait_for_selector('text=O meu dia'); pg.wait_for_timeout(900)
        for r in ['','ag','p','fila','av','n/'+nid,'h/x/'+nid,'v/'+nid]:
            pg.goto(U+'#/'+r); pg.wait_for_timeout(250); sem_scroll(f'tecnico {w} {r}')
        pg.goto(U+'#/v/'+nid); pg.wait_for_selector('#r_feito'); pg.click('button:has-text("Concluir")'); pg.wait_for_timeout(200); sem_scroll(f'tecnico {w} concluir'); pg.click('button:has-text("Em progresso")'); pg.wait_for_timeout(200); sem_scroll(f'tecnico {w} progresso')
        if w==320: pg.screenshot(path='a1_320.png',full_page=True)
    pg.goto(U+'#/'); pg.click('text=Abrir nota'); pg.wait_for_selector('text=Pedido'); pg.screenshot(path='a2_nota320.png',full_page=True)
    b.close()
print('ERROS',errs or 'nenhum'); print('UI6 OK')
