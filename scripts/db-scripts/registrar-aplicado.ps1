<#
  Registra un script de BD ya aplicado (ver db-scripts/README.md, Flujo paso 4): lo mueve de pendientes/ a
  aplicados/<AAAAMMDD>-<nombre>.sql con la linea de cabecera (reemplaza la linea minima
  "-- Change: ... | Task: ..." si es la primera), y renombra su respaldo de rollback/
  (si existe) a rollback/<AAAAMMDD>-<NN-nombre>-rollback.sql. El resto del contenido no se toca.
  Correrlo solo despues de aplicado (por el agente sin errores, o confirmado por el desarrollador).

  Uso:
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/db-scripts/registrar-aplicado.ps1 -Script db-scripts\<change>\pendientes\01-x.sql -Task 2.1 -Base crear -Por agente
    ... -Por manual [-Fecha 2026-10-23]

  Exit code: 0 ok, 2 error (script inexistente, fuera de pendientes/ o destino ya existente).
#>
param(
  [Parameter(Mandatory = $true)][string]$Script,
  [Parameter(Mandatory = $true)][string]$Task,
  [Parameter(Mandatory = $true)][string]$Base,
  [Parameter(Mandatory = $true)][ValidateSet('agente', 'manual')][string]$Por,
  [string]$Fecha = (Get-Date -Format 'yyyy-MM-dd')
)

if (-not (Test-Path $Script)) { Write-Output "ERROR: no existe $Script"; exit 2 }
$origen = (Resolve-Path $Script).Path
$pendientes = Split-Path $origen -Parent
if ((Split-Path $pendientes -Leaf) -ne 'pendientes') { Write-Output "ERROR: $Script no esta en pendientes/"; exit 2 }
$dirChange = Split-Path $pendientes -Parent
$change = Split-Path $dirChange -Leaf
$nombre = Split-Path $origen -Leaf
$prefijo = ([datetime]::ParseExact($Fecha, 'yyyy-MM-dd', $null)).ToString('yyyyMMdd')

$aplicados = Join-Path $dirChange 'aplicados'
New-Item -ItemType Directory -Force -Path $aplicados | Out-Null
$destino = Join-Path $aplicados "$prefijo-$nombre"
if (Test-Path $destino) { Write-Output "ERROR: ya existe $destino"; exit 2 }

$texto = [IO.File]::ReadAllText($origen, [Text.Encoding]::UTF8)
$nl = if ($texto.Contains("`r`n")) { "`r`n" } else { "`n" }
$cabecera = "-- Change: $change | Task: $Task | Base: $Base | Por: $Por | Aplicado: $Fecha"
# La cabecera reemplaza la linea minima "-- Change: ... | Task: ..." si el script ya la trae
$lineas = $texto -split "`r?`n", 2
if ($lineas[0] -match '^-- Change:') { $texto = if ($lineas.Count -gt 1) { $lineas[1] } else { '' } }
[IO.File]::WriteAllText($destino, $cabecera + $nl + $texto, (New-Object Text.UTF8Encoding($false)))
Remove-Item $origen
Write-Output "OK: $destino"

$rollback = Join-Path (Join-Path $dirChange 'rollback') ([IO.Path]::GetFileNameWithoutExtension($nombre) + '-rollback.sql')
if (Test-Path $rollback) {
  $nuevo = Join-Path (Split-Path $rollback -Parent) ("$prefijo-" + (Split-Path $rollback -Leaf))
  Move-Item $rollback $nuevo
  Write-Output "OK: respaldo renombrado a $nuevo"
}
exit 0
