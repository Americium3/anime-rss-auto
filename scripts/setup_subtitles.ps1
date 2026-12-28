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
    $hashes = @{
        'config.json' = 'A9306624F5EC14270A014B647E5C316B6E03A662C369758D1B90697A7B0655B9'
        'preprocessor_config.json' = '7CCC62C6F2765AF1F3B46C00C9B5894426835A05021C8B9C01EECB6DFB542711'
        'tokenizer.json' = '6D8CBD7CD0D8D5815E478DAC67B85A26BBE77C1F5E0C6D76D1CE2ABC0E5F21CA'
        'vocabulary.json' = 'C69260F2AB26D659B7C398F9A2B2B48ED0DF16C3B47D7326782FD9CBA71690C1'
        'model.bin' = '69F74147E3334731BC3A76048724833325D2EC74642FB52620EDA87352E3D4F1'
    }
    $url = 'https://huggingface.co/Systran/faster-whisper-large-v3/resolve/edaa852ec7e145841d8ffdb056a99866b5f0a478'
    New-Item -Type Directory -Force .subtitles/large-v3 | Out-Null
    foreach ($name in $hashes.Keys) {
        $file = ".subtitles/large-v3/$name"
        if ((Test-Path $file) -and (Get-FileHash $file).Hash -eq $hashes[$name]) { continue }
        curl.exe -fsSL --retry 3 -o "$file.part" "$url/${name}?download=true"
        if ($LASTEXITCODE -or (Get-FileHash "$file.part").Hash -ne $hashes[$name]) {
            throw "Could not verify $name"
        }
        Move-Item -LiteralPath "$file.part" -Destination $file -Force
    }
} finally {
    Pop-Location
}
