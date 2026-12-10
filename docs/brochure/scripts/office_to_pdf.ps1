# Export the DOCX and PPTX to PDF with Word and PowerPoint, so their layout can be checked page by page.
# Usage (repo root): powershell -File docs/brochure/scripts/office_to_pdf.ps1 <outDir>
# Each app runs in a job with a timeout; only the instance this script started is closed.
param([Parameter(Mandatory)][string]$OutDir)
$dist = (Resolve-Path (Join-Path $PSScriptRoot '..\dist')).Path
New-Item -ItemType Directory -Force $OutDir | Out-Null

$jobs = @{
  docx = {
    param($src, $dst)
    $app = New-Object -ComObject Word.Application
    $app.DisplayAlerts = 0
    try {
      $doc = $app.Documents.Open($src, $false, $true, $false)
      $doc.ExportAsFixedFormat($dst, 17)
      "docx pages: " + $doc.ComputeStatistics(2)
      $doc.Close($false)
    } finally { $app.Quit() }
  }
  pptx = {
    param($src, $dst)
    $app = New-Object -ComObject PowerPoint.Application
    try {
      $deck = $app.Presentations.Open($src, -1, 0, 0)
      $deck.SaveAs($dst, 32)
      "pptx slides: " + $deck.Slides.Count
      $deck.Close()
    } finally { $app.Quit() }
  }
}

foreach ($kind in 'docx', 'pptx') {
  $before = @(Get-Process WINWORD, POWERPNT -ErrorAction SilentlyContinue).Id
  $src = Join-Path $dist "photocard-generator-brochure-bn.$kind"
  $job = Start-Job -ScriptBlock $jobs[$kind] -ArgumentList $src, (Join-Path $OutDir "$kind.pdf")
  if (Wait-Job $job -Timeout 150) { Receive-Job $job } else { "$kind export timed out"; Stop-Job $job }
  # Office sometimes lingers after Quit(); close only processes that appeared during this export.
  Get-Process WINWORD, POWERPNT -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id } |
    Stop-Process -Force -Confirm:$false -ErrorAction SilentlyContinue
}
