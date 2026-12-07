"""Install or refresh Software Factory's per-user macOS services."""
import argparse
import base64
import hmac
import json
import os
from pathlib import Path
import plistlib
import re
import secrets
import shutil
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import Request, urlopen

from preflight import problems
from settings import DEFAULT_MODELS, FACTORY_HOME, LOCAL_PORT, ROOT, validate_config


def private_file(path, text):
    """Write a new file with permissions set before any bytes are written."""
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as file:
        file.write(text)


def open_dashboard(directory):
    secret=(directory/'local-token').read_text().strip()
    key=base64.urlsafe_b64encode(hmac.digest(secret.encode(),b'open-dashboard','sha256')).decode().rstrip('=')
    origin=f'http://127.0.0.1:{LOCAL_PORT}'
    probe=Request(origin+'/api/snapshot?presence=1',headers={'Authorization':'Bearer '+secret})
    for _ in range(30):
        try:
            with urlopen(probe,timeout=1) as response:
                if json.load(response).get('taskBackend')=='local':
                    subprocess.run(['open',origin+'/#open='+key],check=True)
                    print('Software Factory is running at '+origin)
                    return
        except (URLError, ValueError):
            pass
        time.sleep(0.3)
    raise RuntimeError('The local dashboard did not start. Check '+str(directory/'dashboard.err'))


def initial_settings(repo, checks):
    if not re.fullmatch(r'[\w.-]+/[\w.-]+',repo,re.ASCII):
        raise ValueError('Use the GitHub owner/repo format.')
    response=subprocess.run(['gh','repo','view',repo,'--json','nameWithOwner,defaultBranchRef,viewerPermission,squashMergeAllowed'],
                            capture_output=True,text=True,check=True,timeout=20)
    info=json.loads(response.stdout)
    if info['viewerPermission'] not in ('ADMIN','MAINTAIN','WRITE'):
        raise ValueError('The authenticated GitHub account needs write access to the repository.')
    if not info['squashMergeAllowed']:
        raise ValueError('Enable squash merging for the repository.')
    if not info['defaultBranchRef']:
        raise ValueError('Create the first commit in the repository before installing.')
    repo=info['nameWithOwner']
    provider='codex' if shutil.which('codex') else 'claudeAgent'
    return dict(projects={repo.lower():dict(name=repo,type='Project',repo=repo,branch=info['defaultBranchRef']['name'],
                  check=['git','diff','--check','HEAD'],requiredChecks=checks or ['test'])},
                providers={provider:DEFAULT_MODELS[provider]},readClaudeUsage=False)


def service(directory, runtime, label, args, env):
    domain='gui/'+str(os.getuid())
    agents=Path.home()/'Library/LaunchAgents'
    agents.mkdir(exist_ok=True)
    path=agents/(label+'.plist')
    name=label.rsplit('.',1)[-1].removeprefix('local-')
    configuration=dict(Label=label,ProgramArguments=[str(arg) for arg in args],RunAtLoad=True,KeepAlive=True,
                       WorkingDirectory=str(runtime),EnvironmentVariables=env,
                       StandardErrorPath=str(directory/(name+'.err')),StandardOutPath=str(directory/(name+'.log')))
    target=domain+'/'+label
    loaded=subprocess.run(['launchctl','print',target],capture_output=True).returncode==0
    encoded=plistlib.dumps(configuration)
    if path.exists() and path.read_bytes()==encoded and loaded:
        subprocess.run(['launchctl','kickstart','-k',target],check=True)
        return
    if loaded:
        subprocess.run(['launchctl','bootout',target],check=True)
    path.write_bytes(encoded)
    subprocess.run(['launchctl','bootstrap',domain,str(path)],check=True)


def install(args):
    legacy_installed=(FACTORY_HOME/'app/runner/config.json').is_file() or (FACTORY_HOME/'config.json').is_file()
    local=args.local or bool(args.repo) or not legacy_installed
    directory=FACTORY_HOME/'local' if local else FACTORY_HOME
    if args.open:
        open_dashboard(FACTORY_HOME/'local')
        return
    if sys.platform!='darwin':
        raise ValueError('The installer requires macOS.')
    if (found:=problems(local=local)):
        raise ValueError('\n'.join(found))
    default_config=(directory/'config.json').resolve()
    config_path=Path(os.environ.get('FACTORY_CONFIG_PATH') or default_config).resolve()
    migrate=False
    if config_path.is_file():
        config=json.loads(config_path.read_text())
        if args.repo and not any(project['repo'].lower()==args.repo.lower() for project in config['projects'].values()):
            raise ValueError(f'Add {args.repo} to {config_path} and rerun with --local.')
    elif local and args.repo and config_path==default_config:
        config=initial_settings(args.repo,args.required_check)
        migrate=True
    elif not local and config_path==default_config and (directory/'app/runner/config.json').is_file():
        config=json.loads((directory/'app/runner/config.json').read_text())
        config.setdefault('readClaudeUsage',True)
        migrate=True
    else:
        raise ValueError('Run python3 runner/install.py --repo OWNER/REPO or provide '+str(config_path))
    cloud_json=directory/'cloud.json'
    backend=os.environ.get('FACTORY_TASK_BACKEND') or (json.loads(cloud_json.read_text()).get('taskBackend') if cloud_json.exists() else None)
    if not local and backend!='postgres':
        raise ValueError(f"Set FACTORY_TASK_BACKEND or taskBackend in {cloud_json} to postgres.")
    validate_config(config)

    directory.mkdir(mode=0o700,parents=True,exist_ok=True)
    if migrate:
        private_file(config_path,json.dumps(config,indent=2)+'\n')
    token=directory/'local-token'
    if local and not token.exists():
        private_file(token,secrets.token_urlsafe(32)+'\n')
    runtime=directory/'app'
    t3=directory/'t3'
    (t3/'workflows').mkdir(mode=0o700,parents=True,exist_ok=True)
    if local:
        settings=t3/'userdata'/'settings.json'
        settings.parent.mkdir(mode=0o700,exist_ok=True)
        if not settings.exists():
            private_file(settings,'{"workflowsEnabled": true}\n')
        elif json.loads(settings.read_text()).get('workflowsEnabled') is not True:
            raise ValueError(f'Enable workflows in {settings}, then rerun the installer.')
    shutil.copy2(ROOT/'workflows/factory-stage.ts',t3/'workflows/factory-stage.ts')
    for name in ('runner','public','workflows','lib'):
        shutil.copytree(ROOT/name,runtime/name,dirs_exist_ok=True,ignore=shutil.ignore_patterns('__pycache__','config.json'))
    shutil.copy2(ROOT/'local.mjs',runtime/'local.mjs')
    env={'PATH':os.environ['PATH'],'FACTORY_HOME':str(FACTORY_HOME),'FACTORY_CONFIG_PATH':str(config_path)}
    if local:
        env.update(FACTORY_LOCAL='1', FACTORY_LOCAL_PORT=str(LOCAL_PORT))
    elif os.environ.get('FACTORY_TASK_BACKEND'):
        env['FACTORY_TASK_BACKEND']=backend
    prefix='local.software-factory.'+('local-' if local else '')
    if local or args.t3:
        service(directory,runtime,prefix+'t3',[shutil.which('t3'),'--base-dir',t3,'--no-browser','--host','127.0.0.1',
                                             '--port',4388 if local else 4387],env)
    service(directory,runtime,prefix+'dashboard',[shutil.which('node'),runtime/'local.mjs'],env)
    service(directory,runtime,prefix+'runner',[sys.executable,runtime/'runner/factory.py','--watch'],env)
    if local:
        open_dashboard(directory)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo',metavar='OWNER/REPO',help='Configure a first local project')
    parser.add_argument('--required-check',action='append',metavar='NAME',help='Required GitHub job, repeat for multiple jobs (default: test)')
    parser.add_argument('--local',action='store_true',help='Refresh the local installation')
    parser.add_argument('--open',action='store_true',help='Open the installed local dashboard')
    parser.add_argument('--t3',action='store_true',help='Refresh T3 on an existing hosted runner')
    try:
        install(parser.parse_args())
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        parser.exit(1,f'Factory setup: {error}\n')
