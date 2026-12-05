<#
  Parte un script de db-scripts/<change>/pendientes/ en sentencias listas para enviar de a una a
  execute-query (ver db-scripts/README.md, Flujo paso 3). Es el unico tratamiento permitido del texto:
  saca las lineas SET TERM y el terminador final de cada sentencia, y los comentarios "--" que
  quedan entre sentencias (cabecera del script). El resto sale tal cual, sin reescribir nada.

  Uso:
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/db-scripts/partir-sql.ps1 -Script db-scripts\<change>\pendientes\01-x.sql
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/db-scripts/partir-sql.ps1 -Script <script> -Sentencia 2

  Salida: "SENTENCIAS: N" y cada sentencia entre "--- SENTENCIA i/N ---" y "--- FIN i/N ---".
  Con -Sentencia i, solo esa (para copiarla a execute-query sin ruido).
  Exit code: 0 ok, 2 script inexistente, vacio o con una sentencia sin terminar.
#>
param(
  [Parameter(Mandatory = $true)][string]$Script,
  [int]$Sentencia = 0
)

if (-not (Test-Path $Script)) { Write-Output "ERROR: no existe $Script"; exit 2 }
$lineas = [IO.File]::ReadAllLines((Resolve-Path $Script).Path, [Text.Encoding]::UTF8)

$terminador = ';'
$sentencias = New-Object System.Collections.Generic.List[string]
$actual = New-Object System.Collections.Generic.List[string]
foreach ($l in $lineas) {
  $t = $l.Trim()
  if ($t -match '^SET\s+TERM\s+(\S+)\s*\S*\s*$') { $terminador = $Matches[1]; continue }
  if ($actual.Count -eq 0 -and ($t -eq '' -or $t.StartsWith('--'))) { continue }
  if ($t.EndsWith($terminador)) {
    $actual.Add($l.Substring(0, $l.LastIndexOf($terminador)).TrimEnd())
    $texto = ($actual -join "`n").Trim()
    if ($texto) { $sentencias.Add($texto) }
    $actual.Clear()
  } else {
    $actual.Add($l)
  }
}
if (($actual -join '').Trim()) { Write-Output "ERROR: la ultima sentencia no termina con '$terminador'"; exit 2 }
if ($sentencias.Count -eq 0) { Write-Output "ERROR: el script no tiene sentencias"; exit 2 }

$n = $sentencias.Count
if ($Sentencia -gt 0) {
  if ($Sentencia -gt $n) { Write-Output "ERROR: el script tiene $n sentencias"; exit 2 }
  Write-Output $sentencias[$Sentencia - 1]
  exit 0
}
Write-Output "SENTENCIAS: $n"
for ($i = 0; $i -lt $n; $i++) {
  Write-Output "--- SENTENCIA $($i + 1)/$n ---"
  Write-Output $sentencias[$i]
  Write-Output "--- FIN $($i + 1)/$n ---"
}
exit 0
