"""Register the GLM lane in the factory's T3 as a second Claude Code instance.

The lane runs the same Claude Code agent against an Anthropic-compatible endpoint.
Switching from OpenRouter to the Z.ai subscription only changes the endpoint, the
Keychain entry and the model names below.

Store the key first (you are prompted for it; it is never echoed):
    security add-generic-password -U -s software-factory-openrouter -a factory -w
Then run:
    python3 runner/glm_lane.py            # OpenRouter
    python3 runner/glm_lane.py --zai      # Z.ai GLM Coding Plan
"""
import argparse
import json
import os
import subprocess

from settings import T3

ENDPOINTS = {
    'openrouter': dict(url='https://openrouter.ai/api', keychain='software-factory-openrouter',
                       models=dict(default='z-ai/glm-5.3', strong='z-ai/glm-5.4', fast='z-ai/glm-5.3-flash')),
    'zai': dict(url='https://api.z.ai/api/anthropic', keychain='software-factory-zai',
                models=dict(default='glm-5.3', strong='glm-5.4', fast='glm-5.3-flash')),
}


def lane(endpoint, key):
    models = endpoint['models']
    plain = [
        ('ANTHROPIC_BASE_URL', endpoint['url']),
        # An empty API key makes Claude Code use the bearer token, not a Claude login.
        ('ANTHROPIC_API_KEY', ''),
        # Claude Code also calls small helper models; keep every call on GLM.
        ('ANTHROPIC_DEFAULT_HAIKU_MODEL', models['fast']),
        ('ANTHROPIC_DEFAULT_SONNET_MODEL', models['default']),
        ('ANTHROPIC_DEFAULT_OPUS_MODEL', models['strong']),
        ('CLAUDE_CODE_SUBAGENT_MODEL', models['default']),
    ]
    environment = [dict(name=name, value=value, sensitive=False) for name, value in plain]
    environment.append(dict(name='ANTHROPIC_AUTH_TOKEN', value=key, sensitive=True))
    return dict(driver='claudeAgent', displayName='GLM', enabled=True, environment=environment,
                config=dict(customModels=[models['default'], models['strong'], models['fast']]))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--zai', action='store_true', help='Use the Z.ai GLM Coding Plan instead of OpenRouter.')
    endpoint = ENDPOINTS['zai' if parser.parse_args().zai else 'openrouter']
    try:
        key = subprocess.check_output(['security', 'find-generic-password', '-s', endpoint['keychain'], '-w'],
                                      text=True, stderr=subprocess.DEVNULL, timeout=5).strip()
    except subprocess.CalledProcessError:
        raise SystemExit(f"No key in the Keychain under {endpoint['keychain']}. Store it with:\n"
                         f"  security add-generic-password -U -s {endpoint['keychain']} -a factory -w")
    path = T3/'userdata/settings.json'
    settings = json.loads(path.read_text()) if path.exists() else {}
    settings.setdefault('providerInstances', {})['glm'] = lane(endpoint, key)
    tmp = path.with_suffix('.tmp')
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as file:
        json.dump(settings, file, indent=2)
    os.replace(tmp, path)
    print(f"GLM lane registered in T3 against {endpoint['url']}. "
          f"Add \"glm\": \"{endpoint['models']['default']}\" under providers in the factory config.")


if __name__ == '__main__':
    main()
