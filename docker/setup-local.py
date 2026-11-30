#!/usr/bin/env python3
"""Seed runtime secrets; credentials are never included in the image."""
import os,json,secrets,shutil,pathlib,sys
root=pathlib.Path(__file__).resolve().parent.parent
private=root/'docker/private'
private.mkdir(mode=0o700,exist_ok=True)
os.chmod(private,0o700)
config=private/'arthapalana.json'
if not config.exists():
    env={}
    for line in (root.parent/'.env').read_text().splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            key,value=line.split('=',1);env[key.strip()]=value.strip().strip('\"\'')
    data={k:env[k] for k in ('CF_ACCESS_CLIENT_ID','CF_ACCESS_CLIENT_SECRET')}
    data.update(NOCODB_TOKEN=pathlib.Path('/tmp/token.txt').read_text().strip(),RUNNER_SHARED_SECRET=secrets.token_urlsafe(48),ALERT_ENCRYPTION_KEY=secrets.token_urlsafe(48))
    config.write_text(json.dumps(data));os.chmod(config,0o600)
auth=private/'claude';auth.mkdir(mode=0o700,exist_ok=True)
source=pathlib.Path.home()/'.claude/.credentials.json'
if not (auth/'.credentials.json').exists() or '--refresh-auth' in sys.argv:
    data=json.loads(source.read_text()).get('claudeAiOauth',{})
    account=json.loads((pathlib.Path.home()/'.claude.json').read_text()).get('oauthAccount',{})
    if not data.get('refreshToken') or data.get('subscriptionType') not in ('pro','max','team','enterprise'):
        raise RuntimeError('A Claude subscription login is required; API keys are not accepted.')
    if account.get('hasExtraUsageEnabled') is not False:
        raise RuntimeError('Disable Claude extra usage before enabling the subscription-only research trial.')
    # No personal hooks, plugins, projects, MCP credentials or API helpers are copied.
    for name,value in [('.credentials.json',{'claudeAiOauth':data}),('.claude.json',{'oauthAccount':account,'hasCompletedOnboarding':True})]:
        (auth/name).write_text(json.dumps(value));os.chmod(auth/name,0o600)
runtime=root/'docker/runtime';runtime.mkdir(mode=0o700,exist_ok=True)
binary=shutil.which('claude')
if not (runtime/'claude').exists() or '--refresh-runtime' in sys.argv:
    if not binary:raise RuntimeError('Install and sign into claude before building the app.')
    shutil.copyfile(binary,runtime/'claude');os.chmod(runtime/'claude',0o755)
document_token=private/'documents-token'
if not document_token.exists():
    document_token.write_text(secrets.token_urlsafe(48));os.chmod(document_token,0o600)
print('Private runtime configuration and Claude Code runtime ready. No credentials printed.')
