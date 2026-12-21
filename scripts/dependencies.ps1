[CmdletBinding(DefaultParameterSetName = 'Check')]
param(
    [Parameter(ParameterSetName = 'Check')][switch]$Check,
    [Parameter(ParameterSetName = 'Install')][switch]$Install,
    [switch]$Json
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Test-WebViewRuntime {
    $id = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    foreach ($root in @('HKLM:\SOFTWARE\WOW6432Node', 'HKLM:\SOFTWARE', 'HKCU:\SOFTWARE')) {
        $version = Get-ItemPropertyValue -Path "$root\Microsoft\EdgeUpdate\Clients\$id" -Name pv -ErrorAction SilentlyContinue
        if ($version -and $version -ne '0.0.0.0') { return $true }
    }
    return $false
}

function Get-MemEditorDependencies {
    [PSCustomObject]@{ name='WebView2 Runtime'; installed=(Test-WebViewRuntime); package='Microsoft.EdgeWebView2Runtime'; optional=$false }
    [PSCustomObject]@{ name='OpenSSH Client'; installed=[bool](Get-Command ssh.exe -ErrorAction SilentlyContinue); package='OpenSSH.Client'; optional=$true }
}

$items = @(Get-MemEditorDependencies)
if ($Install) {
    if (!$items[0].installed) {
        if (!(Get-Command winget.exe -ErrorAction SilentlyContinue)) {
            throw 'Install WebView2 Evergreen Runtime from https://developer.microsoft.com/microsoft-edge/webview2/ and retry.'
        }
        & winget.exe install --id Microsoft.EdgeWebView2Runtime --exact --source winget --silent --disable-interactivity | Out-Null
        if ($LASTEXITCODE -ne 0 -and !(Test-WebViewRuntime)) { throw "WebView2 installation failed ($LASTEXITCODE)." }
    }
    if (!$items[1].installed) {
        $arguments = '-NoProfile -NonInteractive -Command "Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0 -ErrorAction Stop | Out-Null"'
        $child = Start-Process -FilePath "$PSHOME\powershell.exe" -Verb RunAs -WindowStyle Hidden -ArgumentList $arguments -PassThru -Wait
        if ($child.ExitCode -ne 0) { throw 'OpenSSH Client installation failed.' }
    }
    $items = @(Get-MemEditorDependencies)
}
if ($Json) {
    ConvertTo-Json -InputObject $items -Compress
} else {
    $items | Format-Table name,installed,optional,package
    if ($items.installed -contains $false) { exit 1 }
}
