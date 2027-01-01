$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    if (!(Test-Path .subtitles/venv/Scripts/python.exe)) {
        python3.11 -m venv .subtitles/venv
        if ($LASTEXITCODE) { throw 'Could not create the subtitle environment.' }
    }
    & .subtitles/venv/Scripts/python.exe -m pip install --disable-pip-version-check --no-cache-dir `
        faster-whisper==1.2.1 ctranslate2==4.9.5 nvidia-cublas-cu12==12.9.2.10 `
        nvidia-cudnn-cu12==9.29.0.40 nvidia-cuda-runtime-cu12==12.9.79
    if ($LASTEXITCODE) { throw 'Could not install the speech recognition packages.' }
    if (!(Test-Path .subtitles/torch/Scripts/python.exe)) {
        python3.11 -m venv .subtitles/torch
        if ($LASTEXITCODE) { throw 'Could not create the second subtitle environment.' }
    }
    $pip = @('-m', 'pip', 'install', '--disable-pip-version-check', '--no-cache-dir')
    & .subtitles/torch/Scripts/python.exe @pip torch==2.9.1 --index-url https://download.pytorch.org/whl/cu128
    if ($LASTEXITCODE) { throw 'Could not install PyTorch.' }
    & .subtitles/torch/Scripts/python.exe @pip transformers==4.57.6 accelerate==1.12.0 nagisa==0.2.11 `
        soynlp==0.0.493 librosa==0.11.0 soundfile==0.13.1 BS-RoFormer==0.3.10
    if ($LASTEXITCODE) { throw 'Could not install the packages for voices and the second hearing.' }
    # Without its own list of packages: that one brings a web server and a demo page.
    & .subtitles/torch/Scripts/python.exe @pip --no-deps qwen-asr==0.0.6
    if ($LASTEXITCODE) { throw 'Could not install Qwen3-ASR.' }

    # folder, pinned revision, and every file with its SHA-256
    $models = @(
        @{ To = 'large-v3'; From = 'Systran/faster-whisper-large-v3/resolve/edaa852ec7e145841d8ffdb056a99866b5f0a478'; Files = @{
            'config.json' = 'A9306624F5EC14270A014B647E5C316B6E03A662C369758D1B90697A7B0655B9'
            'preprocessor_config.json' = '7CCC62C6F2765AF1F3B46C00C9B5894426835A05021C8B9C01EECB6DFB542711'
            'tokenizer.json' = '6D8CBD7CD0D8D5815E478DAC67B85A26BBE77C1F5E0C6D76D1CE2ABC0E5F21CA'
            'vocabulary.json' = 'C69260F2AB26D659B7C398F9A2B2B48ED0DF16C3B47D7326782FD9CBA71690C1'
            'model.bin' = '69F74147E3334731BC3A76048724833325D2EC74642FB52620EDA87352E3D4F1' } }
        @{ To = 'voices'; From = 'KimberleyJSN/melbandroformer/resolve/ac9b0614ab3cd7f77219e18ba494dfd93956c348'; Files = @{
            'MelBandRoformer.ckpt' = '87201F4D31AFB5BC79993230FC49446918425574DB48C01C405E44F365C7559E' } }
        @{ To = 'second'; From = 'Qwen/Qwen3-ASR-1.7B/resolve/7278e1e70fe206f11671096ffdd38061171dd6e5'; Files = @{
            'chat_template.json' = '75A8CFCA24F00DE72D796FBFED6858FC9614EF3DABD8696684CC3BC03A9C58FF'
            'config.json' = '2E74A751548B8AD7D7526D29365AD8144C345D8B412B1152D25DC6698452712F'
            'generation_config.json' = '1DA527824D81E07118FACFF437E03F2E24A23311E3BDEB2368973FE77E5F275C'
            'merges.txt' = '8831E4F1A044471340F7C0A83D7BD71306A5B867E95FD870F74D0C5308A904D5'
            'preprocessor_config.json' = '45E120A4EDA2C20C5D7F2EA9354E63536BF35E27AA573FB7CDF78017B378770D'
            'tokenizer_config.json' = '4942D005604266809309CABC9F4E9CB89CE855D59B14681FDC0E1CC62EA26C4C'
            'vocab.json' = 'CA10D7E9FB3ED18575DD1E277A2579C16D108E32F27439684AFA0E10B1440910'
            'model.safetensors.index.json' = 'F994739FE38E5210B9E3E8CE6C6307315E2CEAC3CB630E7B7414D69DCE520F60'
            'model-00001-of-00002.safetensors' = 'A4CD1F1A04D90B757DC7F7DD26254E69A013B19E80EFE590A83C6A3BDE8608D6'
            'model-00002-of-00002.safetensors' = '6E0B9D9E09E2E0238E7EF3CC8A484AB387E91B90F1900BEDF88BC92D7929CCFC' } }
        @{ To = 'aligner'; From = 'Qwen/Qwen3-ForcedAligner-0.6B/resolve/c7cbfc2048c462b0d63a45797104fc9db3ad62b7'; Files = @{
            'chat_template.json' = '75A8CFCA24F00DE72D796FBFED6858FC9614EF3DABD8696684CC3BC03A9C58FF'
            'config.json' = 'D616C65D46C4B90BDC651B0A0963EA932732241140F337F9BB6B0335A9C8EF09'
            'generation_config.json' = '948D089B23BCA1D214E768D59C4438365665F52EC6D33678F4062206B3FBBB8C'
            'merges.txt' = '8831E4F1A044471340F7C0A83D7BD71306A5B867E95FD870F74D0C5308A904D5'
            'preprocessor_config.json' = '45E120A4EDA2C20C5D7F2EA9354E63536BF35E27AA573FB7CDF78017B378770D'
            'tokenizer_config.json' = '3AB80063F8511DEB9566E6AD438D17B7A6277FCFFD52D92854112F19D36BD81C'
            'vocab.json' = 'CA10D7E9FB3ED18575DD1E277A2579C16D108E32F27439684AFA0E10B1440910'
            'model.safetensors' = '47831D0E82F96B20E9034DBA01A075EE06436654719F6A68289E49F1B65CE0E7' } }
    )
    foreach ($model in $models) {
        New-Item -Type Directory -Force ".subtitles/$($model.To)" | Out-Null
        foreach ($name in $model.Files.Keys) {
            $file = ".subtitles/$($model.To)/$name"
            if ((Test-Path $file) -and (Get-FileHash $file).Hash -eq $model.Files[$name]) { continue }
            curl.exe -fsSL --retry 3 -o "$file.part" "https://huggingface.co/$($model.From)/${name}?download=true"
            if ($LASTEXITCODE -or (Get-FileHash "$file.part").Hash -ne $model.Files[$name]) {
                throw "Could not verify $name"
            }
            Move-Item -LiteralPath "$file.part" -Destination $file -Force
        }
    }
} finally {
    Pop-Location
}
