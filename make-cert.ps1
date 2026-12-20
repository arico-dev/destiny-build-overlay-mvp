# Genera un certificado autofirmado local para servir la app por HTTPS en https://127.0.0.1:8787/
# Es necesario para OAuth de Bungie (la Redirect URL registrada debe ser https://127.0.0.1:8787/).
# Uso:  powershell -ExecutionPolicy Bypass -File .\make-cert.ps1
$ErrorActionPreference = 'Stop'
$dir = Join-Path $PSScriptRoot '.cert'
New-Item -ItemType Directory -Force -Path $dir | Out-Null

$cert = New-SelfSignedCertificate `
  -Subject 'CN=127.0.0.1' `
  -CertStoreLocation 'Cert:\CurrentUser\My' `
  -NotAfter (Get-Date).AddYears(2) `
  -KeyExportPolicy Exportable `
  -KeyAlgorithm RSA -KeyLength 2048 `
  -TextExtension @('2.5.29.17={text}IPAddress=127.0.0.1&DNS=localhost')

$chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
$pass = -join (1..32 | ForEach-Object { $chars[(Get-Random -Maximum $chars.Length)] })
$secure = ConvertTo-SecureString -String $pass -AsPlainText -Force

Export-PfxCertificate -Cert ("Cert:\CurrentUser\My\" + $cert.Thumbprint) -FilePath (Join-Path $dir 'dev.pfx') -Password $secure | Out-Null
[System.IO.File]::WriteAllText((Join-Path $dir 'pass.txt'), $pass, (New-Object System.Text.ASCIIEncoding))
Remove-Item ("Cert:\CurrentUser\My\" + $cert.Thumbprint)

Write-Host "Certificado creado en $dir\dev.pfx"
Write-Host "Reinicia node server.mjs y abre https://127.0.0.1:8787/"
