#!/usr/bin/env bash
set -euo pipefail
# No credentials or live endpoints. A local shape check is not a permission or failover test.
export AWS_EC2_METADATA_DISABLED=true AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null
export AWS_CLI_AUTO_PROMPT=off AWS_PAGER=''
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE AWS_ROLE_ARN AWS_WEB_IDENTITY_TOKEN_FILE
cli() {
    aws --no-sign-request --region us-east-1 --endpoint-url http://127.0.0.1:1 --no-cli-pager --output json ec2 "$@"
}
aws --version
create=$(cli create-volume --generate-cli-skeleton input)
status=$(cli describe-volume-status --generate-cli-skeleton output)
switch=$(cli failover-volumes --generate-cli-skeleton input)
for field in MultiAvailabilityZoneConfiguration ConfigurationType StandbyAvailabilityZones AvailabilityZoneId; do
    grep -Fq "\"$field\"" <<< "$create"
done
for field in MultiAvailabilityZoneStatusDetails ReplicationDataState FailoverReadiness; do
    grep -Fq "\"$field\"" <<< "$status"
done
for field in SourceActiveAvailabilityZoneId VolumeId; do
    grep -Fq "\"$field\"" <<< "$switch"
done
# Validate inputs against the parser only. Force DryRun even for this offline check.
cli create-volume --generate-cli-skeleton output --dry-run --availability-zone-id use1-az1 \
    --volume-type gp3 --size 10 --encrypted \
    --multi-availability-zone-configuration '{"ConfigurationType":"multi-az-1","StandbyAvailabilityZones":[{"AvailabilityZoneId":"use1-az2"}]}' >/dev/null
cli failover-volumes --generate-cli-skeleton output --dry-run --volume-id vol-00000000000000000 \
    --source-active-availability-zone-id use1-az1 >/dev/null
echo 'T029_CLI_OFFLINE_PASS create status failover'
