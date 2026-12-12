import {tempDir} from './helpers/temp-dir.mjs';
/**
 * #2062: the PreToolUse hook asks (never denies) before a Bash command of the default list that changes something
 * outside (cloud, cluster, infrastructure state, a public registry, GitHub releases/workflows) or another work place
 * (git reset --hard outside the session's worktree, git worktree remove --force, closing Issues/PRs in a loop), reads
 * through wrappers and shell code, passes read-only verbs, and is turned off by ASC_EXTERNAL_CHANGE_ASK=0.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {externalChangeDecision} from '../src/external-change-guard.mjs';
import {DECISIONS,editContext,preToolUse} from '../src/edit-context.mjs';

const CWD='/r/repo';
const decide=(command,cwd=CWD,env={})=>externalChangeDecision({tool_name:'Bash',cwd,tool_input:{command}},{env});

const ASK=[
 'terraform apply','terraform -chdir=infra apply -auto-approve','tofu destroy','terraform state rm aws_s3_bucket.x','terragrunt run-all apply',
 'pulumi up --yes','cdk deploy','npx cdk deploy','pnpm exec cdk destroy','sam deploy','sls deploy',
 'aws s3 rm s3://b/k','aws s3 sync . s3://b','aws --profile prod ec2 terminate-instances --instance-ids i-1','AWS_PROFILE=x aws iam delete-user --user-name u','aws lambda update-function-code --function-name f',
 'gcloud compute instances delete vm','gcloud run deploy svc','az group delete -n rg',
 'kubectl apply -f k.yaml','kubectl -n prod delete pod p','kubectl --context c scale deploy/a --replicas=0','kubectl rollout restart deploy/a','oc patch dc/a -p x',
 'helm upgrade --install r c','helm -n x uninstall r','ansible-playbook site.yml',
 'npm publish','pnpm publish --access public','yarn npm publish','docker push img:1','docker buildx build --push -t i .','podman push i',
 'gh release create v1','gh workflow run ci.yml','gh run rerun 123','gh repo delete o/r --yes','firebase deploy','vercel --prod','wrangler deploy','fly deploy',
 // indirection: env/sudo/time/timeout prefixes, sh -c, eval, here-documents, substitutions, xargs, subshells
 'env AWS_REGION=x terraform apply','sudo -u ops kubectl apply -f x','time terraform apply','timeout 600 helm upgrade r c','nohup terraform apply &',
 'bash -c "terraform apply"',"sh -c 'kubectl delete ns x'",'eval terraform apply','bash <<EOF\nterraform apply\nEOF','echo $(kubectl delete pod p)',
 'cd infra && terraform apply','(cd infra; terraform apply)','make plan && terraform apply','ls | xargs -n1 kubectl delete pod',
 // bulk close and worktree removal by force
 'for n in 1 2 3; do gh issue close $n; done','gh pr list -q x | xargs -n1 gh pr close','git worktree remove --force .worktrees/x','git worktree remove -f x',
];
const PASS=[
 'terraform plan','terraform init','terraform state list','terraform show','pulumi preview','cdk diff','cdk synth',
 'aws s3 ls s3://b','aws s3 cp s3://b/k .','aws ec2 describe-instances','aws sts get-caller-identity','aws --profile prod s3api list-buckets','aws configure set region x','aws logs tail g','aws ec2 run-instances --dry-run',
 'aws sts assume-role --role-arn a --role-session-name s','aws eks update-kubeconfig --name c','aws logs start-query --log-group-name g','aws logs get-query-results --query-id q',
 'aws codeartifact login --tool npm --domain d','aws rds generate-db-auth-token --hostname h','aws ecr get-login-password',
 'gcloud compute instances list','gcloud config set project p','az vm show -n v','az account set -s x','gcloud auth login',
 'kubectl get pods','kubectl -n prod describe pod p','kubectl logs p','kubectl rollout status deploy/a','kubectl apply --dry-run=client -f x','kubectl diff -f x','kubectl exec p -- ls',
 'helm list','helm template r c','helm upgrade r c --dry-run','ansible-playbook site.yml --check',
 'npm test','npm run build','npm publish --dry-run','pnpm install','docker build -t x .','docker pull i','docker compose push',
 'gh pr create --fill','gh issue close 12','gh release view v1','gh workflow list','gh run list',
 'git push origin feature/x','git reset --soft HEAD~1','git worktree remove .worktrees/x','git commit -m "terraform apply"','echo "kubectl delete pod p"',
 "grep -rn 'terraform apply' docs",'cat <<EOF\nterraform apply\nEOF','vercel','netlify deploy','ls',
];

test('asks for the default list, through wrappers and shell code',()=>{
 for(const c of ASK){
  const d=decide(c);
  assert.equal(d?.decision,'ask',c);
  assert.match(d.reason,/^ASCの外部変更の確認：.+確かめられない実行では行わない/,c);
 }
});
test('passes read-only verbs, dry runs, local commands and quoted text',()=>{
 for(const c of PASS)assert.equal(decide(c),null,c);
});
test('never denies, and ASC_EXTERNAL_CHANGE_ASK=0 turns the list off',()=>{
 for(const c of ASK)assert.notEqual(decide(c)?.decision,'deny',c);
 for(const v of ['0','off','false'])assert.equal(decide('terraform apply',CWD,{ASC_EXTERNAL_CHANGE_ASK:v}),null,v);
 assert.equal(decide('terraform apply',CWD,{ASC_EXTERNAL_CHANGE_ASK:'1'})?.decision,'ask');
 assert.equal(externalChangeDecision({tool_name:'Edit',tool_input:{file_path:'x'}},{env:{}}),null);
 assert.equal(externalChangeDecision(null,{env:{}}),null);
 assert.equal(externalChangeDecision({tool_name:'Bash',tool_input:{command:42}},{env:{}}),null);
});
test('git reset --hard: the own worktree passes; the main checkout with worktrees and another place ask',t=>{
 const dir=tempDir('asc-external-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const main=path.join(dir,'main'),wt=path.join(main,'.worktrees','w'),other=path.join(dir,'other');
 fs.mkdirSync(path.join(main,'.git','worktrees','w'),{recursive:true});fs.mkdirSync(wt,{recursive:true});fs.mkdirSync(path.join(other,'.git'),{recursive:true});
 fs.writeFileSync(path.join(wt,'.git'),`gitdir: ${main}/.git/worktrees/w\n`);
 assert.equal(decide('git reset --hard HEAD',wt),null);
 assert.equal(decide('git reset --hard origin/main',main)?.decision,'ask');
 assert.equal(decide(`git -C ${main} reset --hard`,wt)?.decision,'ask');
 assert.equal(decide(`cd ${other} && git reset --hard`,wt)?.decision,'ask');
 assert.equal(decide('cd "$X" && git reset --hard',wt)?.decision,'ask');
 assert.equal(decide(`cd ${other} && git reset --hard`,other),null,'a checkout without worktrees is the session\'s own');
});
test('hook: an asked call gives only the decision; other calls give exactly the guidance as before',t=>{
 const dir=tempDir('asc-external-hook-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const call=(command,sid)=>({session_id:sid,cwd:CWD,tool_name:'Bash',tool_input:{command}});
 assert.ok(DECISIONS.includes(externalChangeDecision));
 const o={stateDir:path.join(dir,'a')};
 const asked=JSON.parse(preToolUse(call('echo x > src/a.mjs && terraform apply','s'),o)).hookSpecificOutput;
 assert.deepEqual(Object.keys(asked),['hookEventName','permissionDecision','permissionDecisionReason']);assert.equal(asked.permissionDecision,'ask');
 assert.match(JSON.parse(preToolUse(call('echo x > src/a.mjs','s'),o)).hookSpecificOutput.additionalContext,/ASCの案内/,'the asked call did not use up the guidance');
 const o2={stateDir:path.join(dir,'b')},o3={stateDir:path.join(dir,'c')};
 for(const [c,sid] of [['terraform plan','a'],['echo x > src/a.mjs','b'],['git push origin x','c']])assert.equal(preToolUse(call(c,sid),o2),editContext(call(c,sid),o3).output,c);
});

test('#2186 R5: aws with an explicit loopback endpoint is not asked; other clients, tags, other hosts and variables still are',()=>{
 const env={};
 for(const c of ['aws --endpoint-url http://localhost:4566 s3 rm s3://b/k','aws --endpoint-url=http://127.0.0.1:4566 sqs create-queue --queue-name q','aws --endpoint-url http://localhost:4566 --region us-east-1 dynamodb create-table --table-name t','aws --profile local --endpoint-url http://localhost:4566 lambda delete-function --function-name f','aws --endpoint-url http://localhost:4566 cloudformation create-stack --stack-name s --template-body x','aws --endpoint-url http://localhost:4566 --no-verify-ssl s3 rm s3://b/k','aws --endpoint-url http://localhost:4566 s3 rm s3://b/k --endpoint-url=http://127.0.0.1:4566'])
  assert.equal(decide(c,CWD,env),null,c);
 for(const c of ['kubectl --context kind-kind apply -f x','docker push app:dev','docker push localhost:dev','docker push localhost.evil.io/app','docker push registry.example.com:5000/app',
  'docker buildx build -t localhost:5000/x -t ghcr.io/o/x --push .','aws --endpoint-url https://s3.example.com s3 rm s3://b/k','aws --endpoint-url $EP s3 rm s3://b/k','aws --endpoint-url http://localhost@evil.io s3 rm s3://b/k',
  'npm publish --registry https://registry.npmjs.org/','kubectl --server https://10.0.0.1:6443 apply -f x','gh run rerun 123','terraform apply',
  // #2186 review: the destination of the operation, not another option, decides (H1, H2, M1, M2).
  'podman push localhost/app','podman push localhost/app localhost:5000/app','podman push localhost/app docker://ghcr.io/o/app','podman push localhost/app quay.io/me/app','podman image push localhost:5000/x quay.io/me/x',
  'npm --registry=http://localhost:4873 exec -- terraform apply','pnpm dlx wrangler deploy',
  'npm publish --registry http://localhost:4873','pnpm publish --registry=http://[::1]:4873/','helm push chart.tgz oci://ghcr.io/o/charts --kube-apiserver https://127.0.0.1:6443',
  'docker buildx build --push -t localhost:5000/x --cache-to type=registry,ref=ghcr.io/o/x:cache .','docker buildx build -t localhost:5000/x --output=type=image,name=ghcr.io/o/x,push=true .',
  'docker buildx build -t localhost:5000/x -tghcr.io/o/x --push .','kubectl --server https://127.0.0.1:6443 -shttps://prod.example.io apply -f x',
  // Re-review (6db66127d) M1: a server without a scheme is read as https://<value>; M2: another daemon or builder pushes.
  'kubectl --server localhost:6443@prod.example.io apply -f x','helm --kube-apiserver 127.0.0.1:6443@prod.example.io install r c','kubectl --server [::1]:1@evil.io apply -f x',
  'docker --context=prod push localhost:5000/app','docker -H=ssh://prod push localhost:5000/app','docker -Hssh://prod push localhost:5000/app','DOCKER_HOST=ssh://prod docker push localhost:5000/app',
  'export DOCKER_CONTEXT=prod && docker push localhost:5000/app','podman --remote push localhost/app','podman --connection=prod push localhost/app','docker buildx build --builder=remote -t localhost:5000/x --push .',
  // A container push is asked even to a loopback registry: the daemon or builder may be another machine (re-review M3, M4).
  'docker push localhost:5000/app:dev','docker push 127.0.0.1:5000/app','docker push [::1]:5000/app','docker image push localhost:5000/x','docker buildx build -t localhost:5000/x --push .',
  'sh -c "docker push localhost:5000/app"','DOCKER_CONFIG=/x docker push localhost:5000/a',
  // Final review H1: words after '--' belong to the program run in the pod; M1: these aws commands upload to S3 without the endpoint.
  'kubectl run curl --image=curlimages/curl --rm -it --restart=Never -- curl -s http://localhost:8080/health','kubectl create job j --image=x -- tool --server=https://127.0.0.1:6443',
  'aws --endpoint-url http://localhost:4566 cloudformation deploy --template-file t.yaml --stack-name s --s3-bucket b','aws --endpoint-url http://localhost:4566 cloudformation package --template-file t.yaml --s3-bucket b',
  'aws --endpoint-url http://localhost:4566 deploy push --application-name a --s3-location s3://b/k',
  // Recheck M1': other awscli customizations and services not listed stay asked.
  'aws --endpoint-url http://localhost:4566 deploy register --instance-name i --region us-east-1','aws --endpoint-url http://localhost:4566 configservice subscribe --s3-bucket b --sns-topic t --iam-role r',
  'aws --endpoint-url http://localhost:4566 emr create-default-roles','aws --endpoint-url http://localhost:4566 s3 mv s3://a/k s3://b/k --source-region us-east-1','aws --endpoint-url http://localhost:4566 s3 sync s3://a s3://b --source-region=us-east-1','aws --endpoint-url http://localhost:4566 s3 mv s3://a/k s3://b/k --source-reg us-east-1','aws --endpoint-url http://localhost:4566 s3 cp s3://a/k s3://b/k --source=us-east-1',
  // Final review M1: an abbreviated --endpoint-url overrides; M2: '\\' and '@' are read differently by the client.
  'aws --endpoint-url http://localhost:4566 s3 rm s3://b/k --endpoint https://s3.us-east-1.amazonaws.com','aws --endpoint-url http://localhost:4566 sqs delete-queue --queue-url q --endpoint-u=https://sqs.us-east-1.amazonaws.com',
  'aws --endpoint-url http://localhost:4566 s3 rm s3://b/k --e https://x.example.io',"aws --endpoint-url 'http://localhost\\@sqs.us-east-1.amazonaws.com' sqs delete-queue --queue-url q",'aws --endpoint-url http://u@localhost:4566 s3 rm s3://b/k',
  // CodeRabbit: an abbreviated option with a value read as the service; push as the helm subcommand; the child's '--' after npm exec.
  'aws --pro s3 --endpoint-url http://localhost:4566 deploy register --instance-name i','aws --endpoint-url http://localhost:4566 s3api delete-bucket --bucket b --endpoint=https://s3.us-east-1.amazonaws.com',
  'helm push chart.tgz oci://localhost:5000/c --kube-apiserver https://127.0.0.1:6443','npm exec -- kubectl run p --image=x -- curl -s http://localhost:8080/health',
  'kubectl --kubeconfig /x/config --server https://127.0.0.1:6443 apply -f x',
  // Re-review M1, L1, L2: a kubeconfig or HOME named in the command line, a proxy for aws, a helm option value before the verb.
  'KUBECONFIG=/work/bastion.yaml kubectl --server https://127.0.0.1:6443 apply -f x','export KUBECONFIG=/w/k.yaml && helm --kube-apiserver https://127.0.0.1:6443 install r c',
  'env KUBECONFIG=k.yaml kubectl -s https://localhost:6443 delete pod p','HOME=/other kubectl --server https://127.0.0.1:6443 apply -f x','KUBECONFIG+=:/w/bastion.yaml && export KUBECONFIG && kubectl --server https://127.0.0.1:6443 apply -f x','unset KUBECONFIG && kubectl --server https://127.0.0.1:6443 apply -f x',
  'HTTPS_PROXY=http://proxy.corp:3128 aws --endpoint-url http://localhost:4566 s3 rm s3://b/k','helm -n install push chart.tgz oci://ghcr.io/o/c --kube-apiserver https://127.0.0.1:6443',
  'helm --unknown-flag install r c --kube-apiserver https://127.0.0.1:6443',
  // Owner 2026-12-12: kubectl, oc and helm are asked even to a loopback server (a kubeconfig proxy-url, which sudo, env -i or a
  // sourced file can change, decides what they reach); the words after '--' are not aws options either.
  'kubectl --server https://127.0.0.1:6443 apply -f k.yaml','kubectl -s https://localhost:6443 delete pod p','oc --server=https://[::1]:6443 patch dc/a -p x','helm --kube-apiserver https://127.0.0.1:6443 install r c','sh -c "kubectl --server localhost:6443 apply -f x"','kubectl --server localhost:6443 apply -f x','kubectl -s 127.0.0.1:6443/ apply -f x','kubectl --server https://127.0.0.1:6443 run p --image=x -- sh','helm install push ./chart --kube-apiserver https://127.0.0.1:6443','helm -n dev install r c --kube-apiserver https://127.0.0.1:6443','npm exec -- kubectl --server https://127.0.0.1:6443 apply -f x',
  'sudo -u ops kubectl --server https://127.0.0.1:6443 apply -f x','. ./k8s.env && kubectl --server https://127.0.0.1:6443 apply -f x','aws s3 rm s3://b/k -- --endpoint-url http://localhost:4566',
  // Re-review (4c6786726) M1, M3: only a command line that is one aws command; wizard makes its own client.
  "export HTTP''S_PROXY=http://proxy.corp:3128 && aws --endpoint-url http://localhost:4566 s3 rm s3://b/k",'\\. ./proxy.env && aws --endpoint-url http://localhost:4566 s3 rm s3://b/k',
  'export `cat proxy.env` && aws --endpoint-url http://localhost:4566 s3 rm s3://b/k','BASH_ENV=./proxy.env bash -c "aws --endpoint-url http://localhost:4566 s3 rm s3://b/k"','zsh -c "aws --endpoint-url http://localhost:4566 s3 rm s3://b/k"',
  'aws --endpoint-url http://localhost:4566 iam wizard new-role','aws --endpoint-url http://localhost:4566 lambda wizard new-function',
  // CodeRabbit (2nd): a quoted proxy assignment, an ANSI-C quoted word, and variables set from a sourced file.
  "export HTTP_PROXY'='http://proxy.corp:3128 && aws --endpoint-url http://localhost:4566 s3 rm s3://b/k","aws --endpoint-url http://localhost:4566 s3 rm s3://b/k $'--endpo\\151nt-url=https://s3.us-east-1.amazonaws.com'",
  '. ./proxy.env && aws --endpoint-url http://localhost:4566 s3 rm s3://b/k','source .env; aws --endpoint-url http://localhost:4566 s3 rm s3://b/k','export $(cat .env) && aws --endpoint-url http://localhost:4566 s3 rm s3://b/k','env -i aws --endpoint-url http://localhost:4566 s3 rm s3://b/k',
  // Re-review M1, M2: a value-taking option after the service, and words the shell expands.
  'aws --endpoint-url http://localhost:4566 cloudformation --cli-binary-format raw-in-base64-out deploy --template-file t.yaml --stack-name s --s3-bucket b','aws --endpoint-url http://localhost:4566 cloudformation --cli-bin raw-in-base64-out deploy --template-file t.yaml',
  'aws --endpoint-url http://localhost:4566 cloudformation $OP --template-file t.yaml --s3-bucket b','aws --endpoint-url http://localhost:4566 s3 mv s3://a/k s3://b/k $EXTRA','aws --endpoint-url http://localhost:4566 s3 rm s3://b/k --{endpoint-url=https://s3.us-east-1.amazonaws.com,debug}',
  // A joined short option (recheck M6).
  'docker buildx build -t localhost:5000/x -qtghcr.io/o/x --push .','docker buildx build -t localhost:5000/x -qt ghcr.io/o/x --push .','kubectl --server https://127.0.0.1:6443 apply -Rshttps://prod.example.io -f d'])
  assert.equal(decide(c,CWD,env)?.decision,'ask',c);
 // npm exec without a listed operation inside stays unasked.
 for(const c of ['npm exec --registry http://localhost:4873 -- eslint .','pnpm dlx --package create-vite create-vite app','npm --registry http://localhost:4873 install'])assert.equal(decide(c),null,c);
});

test('#2186 R5: a proxy in the hook environment keeps a loopback aws endpoint asked',()=>{
 const c='aws --endpoint-url http://localhost:4566 s3 rm s3://b/k';
 assert.equal(decide(c,CWD,{https_proxy:'http://proxy.corp:3128'})?.decision,'ask');
 assert.equal(decide(c,CWD,{ALL_PROXY:'socks5://p:1080'})?.decision,'ask');
 assert.equal(decide(c,CWD,{HTTPS_PROXY:''}),null);
 // A pipe or a redirection after the aws command keeps it unasked; a command list before it does not.
 for(const x of [c+' | jq . > out.json',c+' 2>&1 | tee log',c+' > /dev/null 2>&1'])assert.equal(decide(x,CWD,{}),null,x);
 for(const x of [c+' || '+c,c+' & ','aws sts get-caller-identity | FOO= '+c,c+' | bash -c "'+c+'"','('+c+')'])assert.equal(decide(x,CWD,{})?.decision,'ask',x);
 assert.equal(decide('cd infra && '+c,CWD,{})?.decision,'ask');
 assert.equal(decide('AWS_PROFILE=local '+c,CWD,{})?.decision,'ask');
 // An IPv6 loopback endpoint is not a glob.
 assert.equal(decide('aws --endpoint-url http://[::1]:4566 s3 rm s3://b/k',CWD,{}),null);
});
