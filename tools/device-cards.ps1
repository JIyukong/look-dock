# Synthetic file-picker fixtures for the second worksheet of the import template.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$target = Join-Path $PSScriptRoot '../output/device-test/numbered'
New-Item -ItemType Directory -Path $target -Force | Out-Null
foreach ($row in @('00123@1|#385754|01|MAIN','00123@2|#785B49|02|DETAIL','T207@1|#44506B|01|MAIN')) {
  $name,$tone,$index,$role = $row.Split('|')
  $bitmap = [Drawing.Bitmap]::new(480,640)
  $canvas = [Drawing.Graphics]::FromImage($bitmap)
  $canvas.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $font = [Drawing.Font]::new('Arial',48,[Drawing.FontStyle]::Bold)
  $caption = [Drawing.Font]::new('Arial',17)
  $digit = [Drawing.Font]::new('Arial',112,[Drawing.FontStyle]::Bold)
  $ink = [Drawing.Brushes]::White
  try {
    $canvas.Clear([Drawing.ColorTranslator]::FromHtml($tone))
    $canvas.DrawRectangle([Drawing.Pens]::White,18,18,444,604)
    $canvas.DrawString('WELOVER   /   TEST',$caption,$ink,46,55)
    $canvas.DrawString($name.Split('@')[0],$font,$ink,40,165)
    $canvas.DrawString($index,$digit,$ink,32,245)
    $canvas.DrawString($role,$caption,$ink,49,433)
    $canvas.DrawString("$name.png",$caption,$ink,49,550)
    $bitmap.Save((Join-Path $target "$name.png"),[Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $canvas.Dispose()
    $bitmap.Dispose()
    $font.Dispose()
    $caption.Dispose()
    $digit.Dispose()
  }
}
