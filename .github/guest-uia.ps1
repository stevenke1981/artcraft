param([Parameter(Mandatory)][int]$AppId, [Parameter(Mandatory)][string]$ReleaseTag)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase

function Find-ByName($Root, [string]$Name, $Type = $null) {
  $condition = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::NameProperty, $Name
  )
  if ($Type) {
    $kind = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, $Type)
    $condition = [Windows.Automation.AndCondition]::new($condition, $kind)
  }
  $Root.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
}

function Invoke-Button($Root, [string]$Name) {
  $button = Find-ByName $Root $Name ([Windows.Automation.ControlType]::Button)
  if (-not $button -or -not $button.Current.IsEnabled -or $button.Current.IsOffscreen) {
    throw "Expected visible enabled button: $Name"
  }
  $point = [Windows.Point]::new(0, 0)
  if (-not $button.TryGetClickablePoint([ref]$point)) { throw "Button has no clickable point: $Name" }
  $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}

function Wait-For([scriptblock]$Condition, [string]$Description) {
  $deadline = (Get-Date).AddSeconds(30)
  do {
    $result = & $Condition
    if ($result) { return $result }
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  throw "Timed out waiting for $Description"
}

$app = Get-Process -Id $AppId
$root = Wait-For {
  $app.Refresh()
  if ($app.HasExited) { throw "ArtCraft exited during UIAutomation discovery: $($app.ExitCode)" }
  if ($app.MainWindowHandle -ne 0) {
    [Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
  }
} 'the ArtCraft window'

if ($ReleaseTag -eq 'artcraft-v0.42.1') {
  $null = Wait-For { Find-ByName $root 'Create your account' } 'the baseline sign-up heading'
  $settings = Find-ByName $root 'Settings'
  if ($settings -and $settings.Current.IsEnabled -and -not $settings.Current.IsOffscreen) {
    $point = [Windows.Point]::new(0, 0)
    if ($settings.TryGetClickablePoint([ref]$point)) { throw 'Baseline Settings remained clickable.' }
  }
  Write-Output 'Reproduced the baseline sign-up gate blocking Settings in the real Windows app.'
  exit 0
}

$null = Wait-For { Find-ByName $root 'Settings' } 'the Settings button'
for ($sample = 0; $sample -lt 32; $sample++) {
  if ((Find-ByName $root 'ArtCraft account') -or (Find-ByName $root 'Create your account')) {
    throw 'Startup opened the ArtCraft account overlay.'
  }
  Start-Sleep -Milliseconds 250
}
Invoke-Button $root 'Settings'
$null = Wait-For { Find-ByName $root 'OpenAI API' } 'the OpenAI API settings button'
Invoke-Button $root 'OpenAI API'
$null = Wait-For { Find-ByName $root 'No API key saved.' } 'native credential status'
$key = Find-ByName $root 'OpenAI API key' ([Windows.Automation.ControlType]::Edit)
if (-not $key -or -not $key.Current.IsEnabled -or -not $key.Current.IsPassword) {
  throw 'Expected an enabled password field in the OpenAI API pane.'
}
Write-Output 'Passed: guest startup, Settings to OpenAI API, and native no-key status in the real Windows app.'
