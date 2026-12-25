# Synthetic PNG test fixtures. No outside media or network.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
foreach ($brand in @('WELOVER','APECTA')) {
  $bitmap = [Drawing.Bitmap]::new(480,640)
  $canvas = [Drawing.Graphics]::FromImage($bitmap)
  $font = [Drawing.Font]::new('Arial',32,[Drawing.FontStyle]::Bold)
  $caption = [Drawing.Font]::new('Arial',14)
  try {
    $tone = if ($brand -eq 'WELOVER') { '#54473F' } else { '#424F54' }
    $canvas.Clear([Drawing.ColorTranslator]::FromHtml($tone))
    $canvas.DrawRectangle([Drawing.Pens]::White,18,18,444,604)
    $canvas.DrawString($brand,$font,[Drawing.Brushes]::White,58,260)
    $canvas.DrawString('TEST  /  SAMPLE ONLY',$caption,[Drawing.Brushes]::White,63,330)
    $bitmap.Save((Join-Path $PSScriptRoot "../output/staging/$brand.png"),[Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $canvas.Dispose()
    $bitmap.Dispose()
    $font.Dispose()
    $caption.Dispose()
  }
}
