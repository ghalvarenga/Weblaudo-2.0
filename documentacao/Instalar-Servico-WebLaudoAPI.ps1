<#
.SYNOPSIS
  Registra a API do WebLaudo novo como servico do Windows (passo 4 do tutorial).
  Baixa o NSSM se necessario, cria/atualiza o servico WebLaudoAPI e inicia.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Instalar-Servico-WebLaudoAPI.ps1
#>
param(
    [string]$ApiPath = "D:\iLabor.NET\Weblaudo-novo\api",
    [string]$ServiceName = "WebLaudoAPI",
    [string]$NssmDir = "C:\Tools\nssm"
)
$ErrorActionPreference = "Stop"

# Exige administrador
$admin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()
    ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw "Execute o PowerShell como Administrador." }

# Node instalado?
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "Node.js nao encontrado. Instale o Node LTS (passo 1) e tente de novo." }
if (-not (Test-Path (Join-Path $ApiPath "server.js"))) { throw "server.js nao encontrado em $ApiPath" }
if (-not (Test-Path (Join-Path $ApiPath ".env"))) { Write-Warning ".env nao encontrado em $ApiPath - confira o passo 2." }

# NSSM: usa o existente ou baixa o oficial
$nssm = Join-Path $NssmDir "win64\nssm.exe"
if (-not (Test-Path $nssm)) {
    Write-Host "Baixando NSSM..."
    $zip = Join-Path $env:TEMP "nssm.zip"
    Invoke-WebRequest "https://nssm.cc/release/nssm-2.24.zip" -OutFile $zip
    Expand-Archive $zip -DestinationPath $env:TEMP -Force
    New-Item -ItemType Directory -Force $NssmDir | Out-Null
    Copy-Item (Join-Path $env:TEMP "nssm-2.24\win64") (Join-Path $NssmDir "win64") -Recurse -Force
}

# Remove servico anterior, se houver
if (Get-Service $ServiceName -ErrorAction SilentlyContinue) {
    & $nssm stop $ServiceName 2>$null
    & $nssm remove $ServiceName confirm
    Start-Sleep -Seconds 2
}

# Cria e configura
& $nssm install $ServiceName $node "server.js"
& $nssm set $ServiceName AppDirectory $ApiPath
& $nssm set $ServiceName DisplayName "WebLaudo API (Node.js)"
& $nssm set $ServiceName Description "API do portal de resultados WebLaudo novo (porta 3100)"
& $nssm set $ServiceName Start SERVICE_AUTO_START
& $nssm set $ServiceName AppStdout (Join-Path $ApiPath "api.log")
& $nssm set $ServiceName AppStderr (Join-Path $ApiPath "api-erro.log")
& $nssm set $ServiceName AppRotateFiles 1
& $nssm set $ServiceName AppRotateBytes 1048576

& $nssm start $ServiceName
Start-Sleep -Seconds 3

# Teste de saude
try {
    $r = Invoke-RestMethod "http://localhost:3100/api/saude" -TimeoutSec 5
    if ($r.ok) { Write-Host "Servico $ServiceName no ar. API respondeu ok." -ForegroundColor Green }
} catch {
    Write-Warning "Servico criado, mas a API nao respondeu. Veja $ApiPath\api-erro.log"
}
Get-Service $ServiceName
