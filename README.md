# BUGGS para Android — GGUF no próprio aparelho

O BUGGS executa modelos GGUF localmente no Android usando llama.cpp via JNI. Não precisa de llama-server, computador externo ou API de LLM.

## Como usar

1. Instale o APK gerado pelo GitHub Actions.
2. Abra Configurações → Modelo GGUF.
3. Toque em **Escolher arquivo .gguf** e selecione o modelo no armazenamento do Android.
4. O app copia o arquivo para sua pasta privada e mantém a cópia para os próximos usos.
5. Toque em **Carregar modelo no aparelho**. Depois de carregar, converse normalmente.

O modelo não é incluído no APK. O usuário escolhe o arquivo GGUF que já possui no dispositivo. O arquivo é copiado para o armazenamento privado do app porque o motor nativo precisa de um caminho de arquivo local.

## Requisitos e limites

- Android 10 (API 29) ou superior.
- Aparelho Android ARM64 (arm64-v8a).
- O motor desta versão usa CPU; aceleração Vulkan/OpenCL não está ativada na configuração atual.
- A RAM e o espaço livre limitam o tamanho do modelo. Em aparelhos com pouca memória, comece com GGUF pequeno (por exemplo, 0.5B–1.5B, quantização Q4). Modelos grandes podem falhar ao carregar ou deixar o aparelho sem memória.
- O contexto inicial é 2048 tokens e o limite de geração é configurável até 2048 tokens.
- Entrada de imagens não está implementada no motor local desta versão.
- A pesquisa DuckDuckGo continua usando internet; a inferência GGUF em si funciona offline depois que o modelo está carregado.

## Tema

O tema **Auto** acompanha o tema claro/escuro do Android. Também é possível selecionar Claro ou Escuro manualmente. A mudança do tema do sistema atualiza a interface quando o Android recria a atividade ou envia a alteração de configuração.

## Build no GitHub Actions

1. Abra a aba **Actions**.
2. Execute **Build BUGGS Android APK** (ou aguarde uma execução após mudanças no app).
3. Baixe o artefato **BUGGS-Android-debug**.
4. Extraia o ZIP e instale app-debug.apk.

O workflow baixa uma versão fixa da biblioteca llama.kt, inicializa as dependências nativas llama.cpp e compila o APK com Android NDK. O artefato é de depuração, não uma versão release assinada.

## Tecnologia

- Interface web local empacotada no Android WebView.
- Inferência nativa GGUF com llama.cpp/llama.kt (JNI).
- Seleção de arquivos por Android Storage Access Framework.
- Pesquisa DuckDuckGo por ponte Android restrita aos domínios oficiais.
