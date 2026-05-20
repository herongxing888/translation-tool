param(
  [Parameter(Mandatory=$true)][string]$PdfPath,
  [Parameter(Mandatory=$true)][string]$OutDir,
  [double]$Scale = 2.0
)

Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Runtime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() |
  Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]

function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}

function AwaitAction($WinRtAction) {
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
  $netTask = $asTask.Invoke($null, @($WinRtAction))
  $netTask.Wait(-1) | Out-Null
}

[Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.RandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null

$resolved = (Resolve-Path -LiteralPath $PdfPath).Path
$baseName = [System.IO.Path]::GetFileNameWithoutExtension($resolved)

$fileOp = [Windows.Storage.StorageFile]::GetFileFromPathAsync($resolved)
$file = Await $fileOp ([Windows.Storage.StorageFile])

$docOp = [Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)
$doc = Await $docOp ([Windows.Data.Pdf.PdfDocument])

$pageCount = $doc.PageCount
Write-Output "Total pages: $pageCount"
$pad = ([string]$pageCount).Length

for ($i = 0; $i -lt $pageCount; $i++) {
  $page = $doc.GetPage([uint32]$i)
  $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opts.DestinationWidth = [uint32]([math]::Round($page.Size.Width * $Scale))
  $opts.DestinationHeight = [uint32]([math]::Round($page.Size.Height * $Scale))

  $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $renderAction = $page.RenderToStreamAsync($stream, $opts)
  AwaitAction $renderAction

  $size = [int]$stream.Size
  $stream.Seek([uint64]0) | Out-Null
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  $loadOp = $reader.LoadAsync([uint32]$size)
  Await $loadOp ([uint32]) | Out-Null
  $buffer = New-Object byte[] $size
  $reader.ReadBytes($buffer)

  $pageNumStr = ([string]($i + 1)).PadLeft($pad, '0')
  $outPath = Join-Path $OutDir ("{0}_page{1}.png" -f $baseName, $pageNumStr)
  [System.IO.File]::WriteAllBytes($outPath, $buffer)
  Write-Output "Wrote $outPath ($size bytes)"

  $reader.Dispose()
  $stream.Dispose()
  $page.Dispose()
}

$doc = $null
