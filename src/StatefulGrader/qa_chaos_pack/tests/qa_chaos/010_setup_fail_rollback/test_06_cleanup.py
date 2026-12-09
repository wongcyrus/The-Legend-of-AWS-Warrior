from helper.aws_cfn_helper import delete_task_stacks


def test_cleanup(json_input):
    delete_task_stacks(json_input)
