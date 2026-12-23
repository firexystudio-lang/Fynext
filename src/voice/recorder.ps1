# Sends the microphone to Fynext as 16 kHz mono sound. Nothing is stored.
$ErrorActionPreference = 'Stop'
$source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Recorder.cs'))
Add-Type -IgnoreWarnings -TypeDefinition $source -ReferencedAssemblies 'System', 'System.Core'
[Fynext.Recorder]::Run()
