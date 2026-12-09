import boto3
from helper.aws_cfn_helper import wait_setup_ready


def test_ready(json_input):
    wait_setup_ready(json_input)
    s3 = boto3.client("s3", region_name=json_input["aws_region"])
    s3.put_object(
        Bucket=json_input["setup_bucket_name"],
        Key="chaos-block-delete.txt",
        Body=b"intentional-delete-failed-marker",
    )
