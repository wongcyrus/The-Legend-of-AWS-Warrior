import boto3


def test_check(json_input):
    sqs = boto3.client("sqs", region_name=json_input["aws_region"])
    resp = sqs.get_queue_url(QueueName=json_input["queue_name"])
    assert resp["QueueUrl"].endswith(json_input["queue_name"])
