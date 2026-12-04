# Trocaletra — PWA em Português (pt-BR)

Aplicativo web progressivo (PWA) de **anagramas e formação de palavras em Português (pt-BR)**, desenvolvido com foco em celulares Android, visual elétrico imersivo **Lima Elétrico (`#99C600` / `#C3FF00` / `#44FF00` / `#FFBB00`)** (com opção **Elétrico Noturno**) e funcionamento **100% offline** sem dependências externas nem etapa de build.

---

## Principais recursos

- **Partidas contínuas com desafios especiais**: forme palavras válidas a partir de 6, 7 ou 8 letras na bandeja, incluindo rodadas especiais (**Letra Âncora**, **Mínimo 4 Letras** e **Super Bandeja**).
- **Português autêntico (Ç e acentos)**: **Ç** é tratado como letra própria (`Ç ≠ C`), enquanto os acentos das vogais são preenchidos automaticamente ao encontrar a palavra no quadro.
- **Visual limpo inspirado nos clássicos**: barra superior única com progresso em 3 estrelas (`60%`, `80%`, `100%`) e cronômetro, quadro aberto em 2 colunas sem caixas ou contadores, e bandeja inferior de 1 linha com espaços fundos para formar as palavras.
- **Palavras Bônus na grade e Léxico Pessoal**: palavras raras ou literárias válidas aparecem diretamente na lista em dourado (`#FFBB00`), somam pontos extras, concedem **+1 dica** a cada 2 descobertas e ficam salvas no seu **Léxico Pessoal** (acessível pelo menu de pausa).
- **Avanço tranquilo aos 60%**: ao descobrir pelo menos 60% das palavras do quadro, o botão discreto **Próxima →** é liberado sem pressa — você decide se deseja continuar completando até 100% ou seguir para a próxima partida.
- **Áudio procedural e resposta tátil**: efeitos sonoros gerados em tempo real via *Web Audio API* (sem arquivos MP3/WAV externos) e vibração tátil opcional.
- **Pensado para celular Android**:
  - Layout fixo em `100dvh` com respeito às áreas seguras (`safe-area-inset-*`), sem rolagem externa durante o jogo.
  - Bandeja adaptada para telas compactas com suporte a toque e teclado físico (`A-Z`, `Ç`, `Backspace`, `Enter`, `Espaço` para embaralhar, `Esc` para limpar).
  - Pausa automática ao minimizar o aplicativo, ocultando o quadro enquanto pausado.
  - Salvamento automático da partida em andamento e das estatísticas pessoais em `localStorage`.

---

## Como abrir no computador ou hospedar no GitHub Pages (subpasta `/trocaletra/`)

O aplicativo utiliza apenas caminhos relativos (`./`) e scripts clássicos compatíveis tanto ao abrir `trocaletra/index.html` diretamente no navegador (`file://`) quanto hospedado em HTTPS (onde o modo PWA instalável e o cache offline via *Service Worker* `trocaletra/sw.js`, isolado no prefixo `trocaletra-`, são ativados sem interferir em outros aplicativos do mesmo repositório).

1. Envie o repositório para o GitHub (por exemplo na branch `main` ou `master`), mantendo o arquivo `.nojekyll` na raiz se presente.
2. Acesse **Settings → Pages** no repositório.
3. Em **Build and deployment**, selecione **Deploy from a branch**, escolha a branch padrão e a pasta `/ (root)` e clique em **Save**.
4. Após a publicação, o jogo estará disponível em HTTPS em:

   `https://<seu-usuario>.github.io/<seu-repositorio>/trocaletra/`

---

## Como instalar no celular Android (Google Chrome)

1. Abra o **Google Chrome** no Android e acesse o endereço HTTPS do aplicativo (`.../trocaletra/`).
2. Toque no botão de instalação na barra superior do jogo (quando exibido) **ou** toque no menu do Chrome (`⋮`, no canto superior direito) e escolha **Instalar aplicativo** / **Adicionar à tela inicial**.
3. Confirme a instalação. O ícone **Trocaletra** será adicionado à tela inicial, abrindo em modo independente (*standalone*) em retrato e funcionando completamente offline.
