# Starts the helper that sees and controls the desktop for Fynext. It only acts on
# requests from Fynext's own process, line by line, and ends together with it.
$ErrorActionPreference = 'Stop'
$source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Host.cs'))
Add-Type -IgnoreWarnings -TypeDefinition $source -ReferencedAssemblies 'System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.Web.Extensions', 'WindowsBase', 'UIAutomationClient', 'UIAutomationTypes'
[Fynext.Host]::Run()
